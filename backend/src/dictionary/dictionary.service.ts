import { BadGatewayException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type {
  DictionaryAudioVariant,
  DictionaryPreferences,
  InternalDictionaryLookupResult,
  PublicDictionaryLookupResult,
} from './dictionary.types';

const EMPTY_CACHE_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class DictionaryService {
  private readonly serviceUrl =
    process.env.DICTIONARY_SERVICE_URL || 'http://localhost:4000';
  private readonly cacheTtlDays = Number(
    process.env.DICTIONARY_CACHE_TTL_DAYS || 30,
  );
  private readonly timeoutMs = Number(
    process.env.DICTIONARY_BACKEND_TIMEOUT_MS || 9000,
  );
  private readonly pending = new Map<string, Promise<PublicDictionaryLookupResult>>();

  constructor(private readonly prisma: PrismaService) {}

  async lookup(
    normalizedWord: string,
    preferences: DictionaryPreferences = {
      source: 'cambridge',
    },
  ): Promise<PublicDictionaryLookupResult> {
    const key = `${preferences.source}:${normalizedWord}`;
    const existing = this.pending.get(key);
    if (existing) return existing;

    const request = this.loadEntry(normalizedWord, preferences);
    this.pending.set(key, request);
    try {
      return await request;
    } finally {
      this.pending.delete(key);
    }
  }

  private async loadEntry(
    normalizedWord: string,
    preferences: DictionaryPreferences,
  ): Promise<PublicDictionaryLookupResult> {
    const cached = await this.prisma.dictionaryEntry.findUnique({
      where: {
        normalizedWord_dictionarySource: {
          normalizedWord,
          dictionarySource: preferences.source,
        },
      },
    });

    if (cached) {
      const payload = cached.payload as unknown as InternalDictionaryLookupResult;
      // Older empty entries may have a much later expiry in the database.
      const deadline = this.hasEntryData(payload)
        ? cached.expiresAt
        : new Date(Math.min(
            cached.updatedAt.getTime() + EMPTY_CACHE_TTL_MS,
            cached.expiresAt?.getTime() ?? Infinity,
          ));
      if (!deadline || deadline.getTime() > Date.now()) {
        return { ...payload, cached: true, expiresAt: deadline?.toISOString() ?? null };
      }
    }

    const internalResult = await this.fetchLookup(normalizedWord, preferences);
    const publicPayload = await this.materializeAudioUrls(internalResult);
    const storedPayload = this.toJson(publicPayload);
    const storedSources = this.toJson(publicPayload.sources);
    const expiresAt = this.hasEntryData(publicPayload)
      ? this.getExpiresAt()
      : new Date(Date.now() + EMPTY_CACHE_TTL_MS);

    await this.prisma.dictionaryEntry.upsert({
      where: {
        normalizedWord_dictionarySource: {
          normalizedWord,
          dictionarySource: preferences.source,
        },
      },
      update: {
        payload: storedPayload,
        sourceMap: storedSources,
        expiresAt,
      },
      create: {
        normalizedWord,
        dictionarySource: preferences.source,
        payload: storedPayload,
        sourceMap: storedSources,
        expiresAt,
      },
    });

    return {
      ...publicPayload,
      cached: false,
      expiresAt: expiresAt?.toISOString() ?? null,
    };
  }

  async expireAudioReferences(id: string) {
    const path = `/dictionary/audio/${id}`;
    // A recording may be shared by multiple spellings or accents. Only expire
    // entries that still point at it, even if a newer lookup just completed.
    await this.prisma.dictionaryEntry.updateMany({
      where: {
        OR: [
          { payload: { path: ['audio', 'uk'], equals: path } },
          { payload: { path: ['audio', 'us'], equals: path } },
        ],
      },
      data: { expiresAt: new Date(0) },
    });
  }

  findAudio(id: string) {
    return this.prisma.dictionaryAudio.findUnique({
      where: { id },
    });
  }

  fetchAudio(sourceUrl: string) {
    return fetch(sourceUrl, {
      headers: {
        'User-Agent':
          process.env.DICTIONARY_USER_AGENT ||
          'Mozilla/5.0 (compatible; DictcardsDictionaryBot/1.0; +https://localhost)',
      },
    });
  }

  private async fetchLookup(
    normalizedWord: string,
    preferences: DictionaryPreferences,
  ): Promise<InternalDictionaryLookupResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const url = new URL('/internal/lookup', this.serviceUrl);
      url.searchParams.set('word', normalizedWord);
      url.searchParams.set('source', preferences.source);

      const response = await fetch(url, {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new BadGatewayException('Dictionary service lookup failed');
      }

      return response.json() as Promise<InternalDictionaryLookupResult>;
    } catch (error) {
      if (error instanceof BadGatewayException) {
        throw error;
      }

      throw new BadGatewayException('Dictionary service unavailable');
    } finally {
      clearTimeout(timeout);
    }
  }

  private async materializeAudioUrls(
    result: InternalDictionaryLookupResult,
  ): Promise<InternalDictionaryLookupResult> {
    return {
      ...result,
      audio: {
        uk: await this.materializeAudioUrl(
          'uk',
          result.audio.uk,
          result.sources.audio,
        ),
        us: await this.materializeAudioUrl(
          'us',
          result.audio.us,
          result.sources.audio,
        ),
      },
    };
  }

  private async materializeAudioUrl(
    variant: DictionaryAudioVariant,
    sourceUrl: string | undefined,
    source: string | undefined,
  ) {
    if (!sourceUrl) {
      return undefined;
    }

    const id = createHash('sha256')
      .update(sourceUrl)
      .digest('hex')
      .slice(0, 24);

    await this.prisma.dictionaryAudio.upsert({
      where: { id },
      update: {
        variant,
        source: source || 'unknown',
        sourceUrl,
      },
      create: {
        id,
        variant,
        source: source || 'unknown',
        sourceUrl,
      },
    });

    return `/dictionary/audio/${id}`;
  }

  private hasEntryData(result: InternalDictionaryLookupResult) {
    return Boolean(result.definitions?.length || result.ipa?.uk || result.ipa?.us ||
      result.audio?.uk || result.audio?.us);
  }

  private getExpiresAt() {
    if (!Number.isFinite(this.cacheTtlDays) || this.cacheTtlDays <= 0) {
      return null;
    }

    return new Date(Date.now() + this.cacheTtlDays * 24 * 60 * 60 * 1000);
  }

  private toJson(value: unknown) {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}
