import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DictionaryController } from './dictionary.controller';

describe('DictionaryController', () => {
  it('rejects invalid lookup words', async () => {
    const controller = new DictionaryController({} as any);

    await expect(controller.lookup('!!!')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects invalid dictionary sources', async () => {
    const controller = new DictionaryController({} as any);

    await expect(controller.lookup('run', 'invalid')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects unknown audio ids', async () => {
    const controller = new DictionaryController({
      findAudio: jest.fn().mockResolvedValue(null),
    } as any);

    await expect(controller.audio('missing', {} as any)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each([404, 410])('invalidates confirmed missing upstream audio (%i)', async (status) => {
    const service = {
      findAudio: jest.fn().mockResolvedValue({ sourceUrl: 'https://example.com/run.mp3' }),
      fetchAudio: jest.fn().mockResolvedValue({ ok: false, status }),
      expireAudioReferences: jest.fn(),
    };
    const res = { setHeader: jest.fn() };
    await expect(new DictionaryController(service as any).audio('run', res as any))
      .rejects.toMatchObject({ status: 404 });
    expect(service.expireAudioReferences).toHaveBeenCalledWith('run');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });

  it.each([403, 429, 503])('preserves audio references on upstream failure (%i)', async (status) => {
    const service = {
      findAudio: jest.fn().mockResolvedValue({ sourceUrl: 'https://example.com/run.mp3' }),
      fetchAudio: jest.fn().mockResolvedValue({ ok: false, status }),
      expireAudioReferences: jest.fn(),
    };
    await expect(new DictionaryController(service as any).audio('run', {} as any))
      .rejects.toMatchObject({ status: 502 });
    expect(service.expireAudioReferences).not.toHaveBeenCalled();
  });
});
