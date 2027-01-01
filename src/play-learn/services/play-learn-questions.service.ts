import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import {
  PLAY_LEARN_QUESTION_TYPE_IDS,
  PLAY_LEARN_QUESTION_TYPES,
} from '../constants/play-learn-question-types.constant';
import {
  CheckPlayLearnQuestionsDto,
  CreatePlayLearnQuestionDto,
  CreatePlayLearnQuestionsDto,
  PlayLearnMilestoneQuestionListQueryDto,
  PlayLearnQuestionListQueryDto,
  UpdatePlayLearnQuestionDto,
} from '../dto/play-learn-question.dto';
import { PlayLearnMilestone } from '../entities/play-learn-milestone.entity';
import { PlayLearnQuestion } from '../entities/play-learn-question.entity';
import {
  PLAY_LEARN_SKILL_ORDER,
  PlayLearnQuestionStatus,
  PlayLearnSkill,
} from '../types/play-learn.type';
import {
  parseQuestionContent,
  readMediaStatus,
  readQuestionTitle,
} from '../utils/play-learn-question-content.util';
import { PlayLearnMediaService } from './play-learn-media.service';
import { PlayLearnTrailsService } from './play-learn-trails.service';

const MAX_FEEDBACK_LENGTH = 500;

/** The question bank of a milestone. */
@Injectable()
export class PlayLearnQuestionsService {
  constructor(
    @InjectRepository(PlayLearnQuestion)
    private readonly questionRepository: Repository<PlayLearnQuestion>,
    @InjectRepository(PlayLearnMilestone)
    private readonly milestoneRepository: Repository<PlayLearnMilestone>,
    private readonly mediaService: PlayLearnMediaService,
    private readonly trailsService: PlayLearnTrailsService,
    private readonly dataSource: DataSource,
  ) {}

  /** The milestone page: its four skills and their question counts. */
  async getHub(milestoneId: string) {
    const milestone = await this.milestoneRepository.findOne({
      where: { id: milestoneId },
      relations: { region: true },
    });
    if (!milestone) throw new NotFoundException('Milestone not found.');

    const [counts, trails] = await Promise.all([
      this.questionRepository
        .createQueryBuilder('question')
        .select('question.skill', 'skill')
        .addSelect('COUNT(*)', 'questions')
        .addSelect('COUNT(DISTINCT question.type)', 'types')
        .where('question.milestoneId = :milestoneId', { milestoneId })
        .groupBy('question.skill')
        .getRawMany<{ skill: string; questions: string; types: string }>(),
      Promise.all(
        PLAY_LEARN_SKILL_ORDER.map((skill) =>
          this.trailsService.getTrail(milestoneId, skill),
        ),
      ),
    ]);

    return {
      milestone: {
        id: milestone.id,
        title: milestone.title,
        description: milestone.description,
        iconName: milestone.iconName,
        status: milestone.status,
        region: { id: milestone.region.id, title: milestone.region.title },
      },
      skills: trails.map((trail) => {
        const count = counts.find((row) => row.skill === trail.skill);
        return {
          ...trail,
          questionCount: Number(count?.questions ?? 0),
          typeCount: Number(count?.types ?? 0),
        };
      }),
    };
  }

  async list(
    milestoneId: string,
    skill: PlayLearnSkill,
    query: PlayLearnQuestionListQueryDto,
  ) {
    const trail = await this.trailsService.getTrail(milestoneId, skill);
    const [page, drafts] = await Promise.all([
      this.findPage(milestoneId, { ...query, skill }),
      this.questionRepository.countBy({
        milestoneId,
        skill,
        status: PlayLearnQuestionStatus.DRAFT,
      }),
    ]);
    return {
      trail,
      stats: { total: trail.activeCount + drafts, drafts },
      ...page,
    };
  }

  /** Questions of all four skills together. */
  async listAll(
    milestoneId: string,
    query: PlayLearnMilestoneQuestionListQueryDto,
  ) {
    if (!(await this.milestoneRepository.existsBy({ id: milestoneId }))) {
      throw new NotFoundException('Milestone not found.');
    }
    return this.findPage(milestoneId, query);
  }

  private async findPage(
    milestoneId: string,
    query: PlayLearnMilestoneQuestionListQueryDto,
  ) {
    const builder = this.questionRepository
      .createQueryBuilder('question')
      .where('question.milestoneId = :milestoneId', { milestoneId });
    if (query.skill) {
      builder.andWhere('question.skill = :skill', { skill: query.skill });
    }
    if (query.type) {
      builder.andWhere('question.type = :type', { type: query.type });
    }
    if (query.status) {
      builder.andWhere('question.status = :status', { status: query.status });
    }
    if (query.media) {
      builder.andWhere('question.mediaStatus = :media', { media: query.media });
    }
    if (query.search) {
      // A search for "shadowing" also finds questions of that format.
      const search = query.search.toLowerCase();
      const types = PLAY_LEARN_QUESTION_TYPE_IDS.filter((id) =>
        PLAY_LEARN_QUESTION_TYPES[id].label.toLowerCase().includes(search),
      );
      builder.andWhere(
        '(question.title ILIKE :search OR question.type = ANY(:types))',
        { search: `%${search.replace(/[\\%_]/g, '\\$&')}%`, types },
      );
    }

    const [questions, total] = await builder
      .orderBy('question.createdAt', 'DESC')
      .addOrderBy('question.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit)
      .getManyAndCount();
    return {
      items: questions.map((question) => this.toRow(question)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getOne(id: string) {
    return this.toDetails(await this.findQuestion(id));
  }

  async create(
    milestoneId: string,
    skill: PlayLearnSkill,
    dto: CreatePlayLearnQuestionDto,
  ) {
    this.assertSkill(skill, dto.type);
    const question = this.questionRepository.create({
      milestoneId,
      skill,
      type: dto.type,
      isPublished: false,
    });
    await this.applyForm(question, dto);
    const saved = await this.dataSource.transaction(async (manager) => {
      await this.trailsService.lockTrail(manager, milestoneId, skill);
      return manager.save(question);
    });
    return this.toDetails(saved);
  }

  /** Says what is wrong in each row of a CSV file. Saves nothing. */
  checkMany(skill: PlayLearnSkill, { questions }: CheckPlayLearnQuestionsDto) {
    return {
      rows: questions.map((row) => {
        this.assertSkill(skill, row.type);
        const type = PLAY_LEARN_QUESTION_TYPES[row.type];
        const { content, invalid, missing } = this.readForm(row.type, row);
        return {
          title: readQuestionTitle(type, content),
          mediaStatus: readMediaStatus(type, content),
          invalid,
          missing,
        };
      }),
    };
  }

  /** Saves every row, or none when one of them is refused. */
  async createMany(
    milestoneId: string,
    skill: PlayLearnSkill,
    dto: CreatePlayLearnQuestionsDto,
  ) {
    const problems: string[] = [];
    // Students get questions in the order they were created.
    const firstTime = Date.now() - dto.questions.length;
    const questions = dto.questions.map((row, position) => {
      this.assertSkill(skill, row.type);
      const question = this.questionRepository.create({
        milestoneId,
        skill,
        type: row.type,
        isPublished: false,
        createdAt: new Date(firstTime + position),
      });
      problems.push(
        ...this.fillQuestion(question, row).map(
          (problem) => `Row ${position + 1}: ${problem}`,
        ),
      );
      return question;
    });
    if (problems.length) throw new BadRequestException(problems);
    await this.mediaService.assertUsable(questions);

    await this.dataSource.transaction(async (manager) => {
      await this.trailsService.lockTrail(manager, milestoneId, skill);
      await manager.save(questions, { chunk: 100 });
    });
    return {
      created: questions.length,
      trail: await this.trailsService.getTrail(milestoneId, skill),
    };
  }

  async update(id: string, dto: UpdatePlayLearnQuestionDto) {
    return this.changeQuestion(id, (question) => this.applyForm(question, dto));
  }

  async updateStatus(id: string, status: PlayLearnQuestionStatus) {
    return this.changeQuestion(id, (question) =>
      this.applyForm(question, {
        content: question.content,
        correctFeedback: question.correctFeedback,
        incorrectFeedback: question.incorrectFeedback,
        status,
      }),
    );
  }

  /** Students keep a published question until the skill is published again. */
  async remove(id: string) {
    const { milestoneId, skill } = await this.findQuestion(id);
    await this.dataSource.transaction(async (manager) => {
      await this.trailsService.lockTrail(manager, milestoneId, skill);
      await manager.softDelete(PlayLearnQuestion, { id });
    });
    return { id, trail: await this.trailsService.getTrail(milestoneId, skill) };
  }

  private async changeQuestion(
    id: string,
    change: (question: PlayLearnQuestion) => Promise<void>,
  ) {
    const { milestoneId, skill } = await this.findQuestion(id);
    const saved = await this.dataSource.transaction(async (manager) => {
      await this.trailsService.lockTrail(manager, milestoneId, skill);
      // Read again: it may have been published or deleted before the lock.
      const question = await manager.findOneBy(PlayLearnQuestion, { id });
      if (!question) throw new NotFoundException('Question not found.');
      await change(question);
      return manager.save(question);
    });
    return this.toDetails(saved);
  }

  private assertSkill(skill: PlayLearnSkill, type: string): void {
    if (PLAY_LEARN_QUESTION_TYPES[type].skill !== skill) {
      throw new BadRequestException(`${type} is not a ${skill} question type.`);
    }
  }

  private async applyForm(
    question: PlayLearnQuestion,
    dto: UpdatePlayLearnQuestionDto,
  ): Promise<void> {
    const problems = this.fillQuestion(question, dto);
    if (problems.length) throw new BadRequestException(problems);
    await this.mediaService.assertUsable([question]);
  }

  private readForm(
    typeId: string,
    dto: Omit<UpdatePlayLearnQuestionDto, 'status'>,
  ) {
    const form = parseQuestionContent(
      PLAY_LEARN_QUESTION_TYPES[typeId],
      dto.content,
    );
    for (const key of ['correctFeedback', 'incorrectFeedback'] as const) {
      if (!dto[key]) form.missing.push(`${key} is required.`);
      if (dto[key].length > MAX_FEEDBACK_LENGTH) {
        form.invalid.push(
          `${key} can have at most ${MAX_FEEDBACK_LENGTH} characters.`,
        );
      }
    }
    return form;
  }

  /**
   * Returns what stops the question from being saved. A draft may be
   * unfinished. A question students can get may not.
   */
  private fillQuestion(
    question: PlayLearnQuestion,
    dto: UpdatePlayLearnQuestionDto,
  ): string[] {
    const type = PLAY_LEARN_QUESTION_TYPES[question.type];
    const { content, invalid, missing } = this.readForm(question.type, dto);

    const mustBeComplete =
      dto.status === PlayLearnQuestionStatus.ACTIVE || question.isPublished;
    const problems = mustBeComplete ? [...invalid, ...missing] : invalid;
    if (problems.length) return problems;

    Object.assign(question, {
      content,
      title: readQuestionTitle(type, content),
      mediaStatus: readMediaStatus(type, content),
      correctFeedback: dto.correctFeedback,
      incorrectFeedback: dto.incorrectFeedback,
      status: dto.status,
    });
    return [];
  }

  private async findQuestion(id: string): Promise<PlayLearnQuestion> {
    const question = await this.questionRepository.findOneBy({ id });
    if (!question) throw new NotFoundException('Question not found.');
    return question;
  }

  private toRow(question: PlayLearnQuestion) {
    return {
      id: question.id,
      skill: question.skill,
      type: question.type,
      typeLabel: PLAY_LEARN_QUESTION_TYPES[question.type].label,
      title: question.title,
      mediaStatus: question.mediaStatus,
      status: question.status,
      isPublished: question.isPublished,
      createdAt: question.createdAt,
    };
  }

  private async toDetails(question: PlayLearnQuestion) {
    const [files, trail] = await Promise.all([
      this.mediaService.getLinks([question]),
      this.trailsService.getTrail(question.milestoneId, question.skill),
    ]);
    return {
      ...this.toRow(question),
      milestoneId: question.milestoneId,
      content: question.content,
      correctFeedback: question.correctFeedback,
      incorrectFeedback: question.incorrectFeedback,
      files,
      trail,
    };
  }
}
