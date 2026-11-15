import { Test, TestingModule } from '@nestjs/testing';
import { DictcardsController } from './dictcards.controller';
import { DictcardsService } from './dictcards.service';
import type { JwtUser } from '../auth/interfaces/jwt-user.interface';

describe('DictcardsController', () => {
  let controller: DictcardsController;
  let dictcardsService: {
    findAll: jest.Mock;
    updateTerm: jest.Mock;
  };

  const user: JwtUser = {
    userId: 'user-1',
    username: 'alice',
  };

  beforeEach(async () => {
    dictcardsService = {
      findAll: jest.fn(),
      updateTerm: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DictcardsController],
      providers: [
        {
          provide: DictcardsService,
          useValue: dictcardsService,
        },
      ],
    }).compile();

    controller = module.get<DictcardsController>(DictcardsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('passes the authenticated user into list queries', async () => {
    dictcardsService.findAll.mockResolvedValue([]);

    await controller.findAll(user, '10', '5');

    expect(dictcardsService.findAll).toHaveBeenCalledWith(user, 10, 5, undefined);
  });

  it('passes the title query along with pagination and the authenticated user', async () => {
    await controller.findAll(user, '20', '20', 'Test lesson');

    expect(dictcardsService.findAll).toHaveBeenCalledWith(user, 20, 20, 'Test lesson');
  });

  it('passes the authenticated user, module, term, and draft to single-term updates', async () => {
    const draft = { term: 'bore', definition: 'To give birth to young', image: null };
    const savedTerm = { id: 'term-1', ...draft, position: 2, isFavorite: true };
    dictcardsService.updateTerm.mockResolvedValue(savedTerm);

    await expect(controller.updateTerm(user, 'module-1', 'term-1', draft))
      .resolves.toEqual(savedTerm);

    expect(dictcardsService.updateTerm).toHaveBeenCalledWith(
      user,
      'module-1',
      'term-1',
      draft,
    );
  });
});
