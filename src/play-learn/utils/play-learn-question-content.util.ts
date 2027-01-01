import type {
  PlayLearnField,
  PlayLearnFields,
  PlayLearnQuestionType,
} from '../constants/play-learn-question-types.constant';
import type { PlayLearnQuestionContent } from '../types/play-learn.type';
import { PlayLearnMediaStatus } from '../types/play-learn.type';
import { plainText, splitWords } from './play-learn-text.util';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TITLE_LENGTH = 300;

export interface PlayLearnMediaFile {
  fileId: string;
  media: 'audio' | 'image';
}

export interface ParsedQuestionContent {
  content: PlayLearnQuestionContent;
  /** Wrong shape or too long. Never stored, not even as a draft. */
  invalid: string[];
  /** To finish before the question can be active. Fine for a draft. */
  missing: string[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isEmpty = (value: unknown): value is null | undefined =>
  value === undefined || value === null;

class ContentReader {
  readonly invalid: string[] = [];
  readonly missing: string[] = [];

  readFields(
    fields: PlayLearnFields,
    raw: Record<string, unknown>,
    path: string,
  ): Record<string, unknown> {
    for (const key of Object.keys(raw)) {
      if (!Object.hasOwn(fields, key)) {
        this.invalid.push(`${path}${key} is not a field of this question.`);
      }
    }
    const result: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(fields)) {
      result[key] = this.readField(field, raw[key], `${path}${key}`);
    }
    for (const [key, field] of Object.entries(fields)) {
      if (field.kind === 'index') {
        this.checkIndex(result[key], result[field.of], `${path}${key}`);
      }
    }
    return result;
  }

  private readField(
    field: PlayLearnField,
    value: unknown,
    path: string,
  ): unknown {
    switch (field.kind) {
      case 'text':
        return this.readText(value, field.max, !field.optional, path);
      case 'number': {
        if (isEmpty(value)) return field.default;
        const allowed = field.values
          ? field.values.includes(value as number)
          : Number.isInteger(value) &&
            (value as number) >= field.min &&
            (value as number) <= field.max;
        if (!allowed) {
          this.invalid.push(
            field.values
              ? `${path} must be one of ${field.values.join(', ')}.`
              : `${path} must be a whole number from ${field.min} to ${field.max}.`,
          );
        }
        return value;
      }
      case 'flag':
        if (isEmpty(value)) return field.default;
        if (typeof value !== 'boolean') {
          this.invalid.push(`${path} must be true or false.`);
        }
        return value;
      case 'file':
        if (isEmpty(value) || value === '') {
          if (!field.optional) this.missing.push(`${path} is required.`);
          return null;
        }
        if (typeof value !== 'string' || !UUID.test(value)) {
          this.invalid.push(`${path} must be a file id.`);
        }
        return value;
      case 'index':
        if (isEmpty(value)) {
          this.missing.push(`${path} is required.`);
          return null;
        }
        if (!Number.isInteger(value) || (value as number) < 0) {
          this.invalid.push(`${path} must be a position starting at 0.`);
        }
        return value;
      case 'texts':
        return this.readArray(value, field.min, field.max, path).map(
          (item, position) =>
            this.readText(
              item,
              field.length,
              true,
              `${path}[${position + 1}]`,
            ),
        );
      case 'list':
        return this.readArray(value, field.min, field.max, path).map(
          (item, position) => {
            const itemPath = `${path}[${position + 1}]`;
            if (!isObject(item)) {
              this.invalid.push(`${itemPath} must be an object.`);
              return {};
            }
            return this.readFields(field.fields, item, `${itemPath}.`);
          },
        );
    }
  }

  private readText(
    value: unknown,
    max: number,
    required: boolean,
    path: string,
  ): string {
    if (!isEmpty(value) && typeof value !== 'string') {
      this.invalid.push(`${path} must be text.`);
      return '';
    }
    const text = (value ?? '').trim();
    if (text.length > max) {
      this.invalid.push(`${path} can have at most ${max} characters.`);
    }
    if (!text && required) this.missing.push(`${path} is required.`);
    return text;
  }

  private readArray(
    value: unknown,
    min: number,
    max: number,
    path: string,
  ): unknown[] {
    if (!isEmpty(value) && !Array.isArray(value)) {
      this.invalid.push(`${path} must be a list.`);
      return [];
    }
    const list: unknown[] = value ?? [];
    if (list.length > max) {
      this.invalid.push(`${path} can have at most ${max} items.`);
      return [];
    }
    if (list.length < min) {
      this.missing.push(`${path} needs at least ${min} items.`);
    }
    return list;
  }

  private checkIndex(index: unknown, target: unknown, path: string): void {
    if (typeof index !== 'number') return;
    const size =
      typeof target === 'string'
        ? splitWords(target).length
        : Array.isArray(target)
          ? target.length
          : 0;
    if (index >= size) this.missing.push(`${path} points to nothing.`);
  }
}

export const parseQuestionContent = (
  type: PlayLearnQuestionType,
  raw: unknown,
): ParsedQuestionContent => {
  const reader = new ContentReader();
  if (!isObject(raw)) {
    return { content: {}, invalid: ['content must be an object.'], missing: [] };
  }
  const content = reader.readFields(type.fields, raw, '');
  const missing = reader.missing;
  if (!reader.invalid.length && !missing.length) {
    missing.push(...(type.check?.(content) ?? []));
  }
  return { content, invalid: reader.invalid, missing };
};

/** Every audio and picture used by a question, in form order. */
export const readMediaFiles = (
  fields: PlayLearnFields,
  content: Record<string, unknown>,
): PlayLearnMediaFile[] =>
  Object.entries(fields).flatMap(([key, field]) => {
    const value = content[key];
    if (field.kind === 'file' && typeof value === 'string') {
      return [{ fileId: value, media: field.media }];
    }
    if (field.kind === 'list' && Array.isArray(value)) {
      return (value as Record<string, unknown>[]).flatMap((item) =>
        readMediaFiles(field.fields, item),
      );
    }
    return [];
  });

/** How many audio and picture slots must be filled. */
const countRequiredFiles = (fields: PlayLearnFields): number =>
  Object.values(fields).reduce((total, field) => {
    if (field.kind === 'file') return total + (field.optional ? 0 : 1);
    if (field.kind === 'list') {
      return total + field.min * countRequiredFiles(field.fields);
    }
    return total;
  }, 0);

export const readMediaStatus = (
  type: PlayLearnQuestionType,
  content: PlayLearnQuestionContent,
): PlayLearnMediaStatus => {
  const uploaded = readMediaFiles(type.fields, content).length;
  if (uploaded < countRequiredFiles(type.fields)) {
    return PlayLearnMediaStatus.MISSING;
  }
  return uploaded ? PlayLearnMediaStatus.UPLOADED : PlayLearnMediaStatus.NONE;
};

/** "clips.text" joins that field of every clip. */
export const readQuestionTitle = (
  type: PlayLearnQuestionType,
  content: PlayLearnQuestionContent,
): string => {
  const [key, itemKey] = type.titleField.split('.');
  const value = content[key];
  const raw = itemKey
    ? (value as Record<string, string>[])
        .map((item) => item[itemKey])
        .filter(Boolean)
        .join(' · ')
    : (value as string);
  return (plainText(raw) || `Untitled ${type.label}`).slice(0, TITLE_LENGTH);
};
