import {
  CoursePaymentProvider,
  CourseProviderEnvironment,
  CourseProviderVerificationStatus,
} from '../types/course-commerce.type';
import { CourseCommerceService } from './course-commerce.service';

describe('CourseCommerceService App Store charged price', () => {
  it('stores the verified Apple milliunit price and ISO currency', async () => {
    const transaction = {
      id: 'provider-transaction',
      orderId: 'order',
      provider: CoursePaymentProvider.APP_STORE,
      productId: 'course.lifetime',
      tokenHash: null,
      providerTransactionId: null,
      environment: CourseProviderEnvironment.DEVELOPMENT,
      verificationStatus: CourseProviderVerificationStatus.PENDING,
      verifiedAt: null,
      verificationPayload: null,
      providerPriceMilliunits: null,
      providerCurrency: null,
    };
    const query = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    const repository = {
      findOne: jest.fn().mockResolvedValue(transaction),
      createQueryBuilder: jest.fn().mockReturnValue(query),
      save: jest.fn().mockImplementation((value) => Promise.resolve(value)),
    };
    const manager = {
      getRepository: jest.fn().mockReturnValue(repository),
    };
    const service = Object.create(
      CourseCommerceService.prototype,
    ) as CourseCommerceService;
    type TransactionCallback = (value: typeof manager) => Promise<void>;
    Object.assign(service, {
      dataSource: {
        transaction: jest.fn((callback: TransactionCallback) =>
          callback(manager),
        ),
      },
      lockProviderTransactionIdentity: jest.fn(),
      assertTransactionNotUsedByPackage: jest.fn(),
    });

    type VerificationWriter = {
      markProviderTransactionVerified(params: {
        order: {
          id: string;
          providerSnapshot: {
            provider: CoursePaymentProvider;
            productId: string;
          };
        };
        tokenHash: string;
        providerTransactionId: string;
        environment: CourseProviderEnvironment;
        payload: Record<string, unknown>;
        providerPriceMilliunits: number;
        providerCurrency: string;
      }): Promise<void>;
    };

    await (
      service as unknown as VerificationWriter
    ).markProviderTransactionVerified({
      order: {
        id: 'order',
        providerSnapshot: {
          provider: CoursePaymentProvider.APP_STORE,
          productId: 'course.lifetime',
        },
      },
      tokenHash: 'token-hash',
      providerTransactionId: 'apple-transaction',
      environment: CourseProviderEnvironment.SANDBOX,
      payload: { source: 'app_store_server_api' },
      providerPriceMilliunits: 6990,
      providerCurrency: 'usd',
    });

    expect(transaction.providerPriceMilliunits).toBe('6990');
    expect(transaction.providerCurrency).toBe('USD');
    expect(repository.save).toHaveBeenCalledWith(transaction);
  });
});
