import { MongoClient, type Collection } from 'mongodb';

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

export const LANGUAGES = ['pt', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

export const PLANS = ['MONTHLY', 'YEARLY'] as const;
export type Plan = (typeof PLANS)[number];

export interface Preferences {
  /** null = a pessoa ainda não escolheu (o frontend usa o tema do aparelho). */
  theme: Theme | null;
  /** Idioma das explicações do gabarito. null = a pessoa ainda não escolheu (vale português). */
  language: Language | null;
  premium: { active: boolean; plan: Plan | null; since: string | null };
}

/**
 * Preferências por usuário (tema e plano premium). Ficam no MongoDB, fora do Postgres, porque são um
 * documento pequeno e solto por pessoa, que muda de forma independente do resto dos dados.
 */
export interface PreferencesStore extends PreferencesReader, PreferencesWriter, PreferencesEraser {
  close(): Promise<void>;
}

/** Leitura: o que o jogo precisa para escolher o idioma da correção e liberar os desafios extras. */
export interface PreferencesReader {
  get(userId: string): Promise<Preferences>;
}

/** Escrita: o que a própria pessoa muda na conta (tema, idioma e plano). */
export interface PreferencesWriter {
  setTheme(userId: string, theme: Theme): Promise<Preferences>;
  setLanguage(userId: string, language: Language): Promise<Preferences>;
  /** Assinatura simulada: não existe cobrança de verdade. */
  subscribe(userId: string, plan: Plan, now: Date): Promise<Preferences>;
  cancel(userId: string): Promise<Preferences>;
}

/** Limpeza: quando a conta deixa de existir, as preferências vão junto. */
export interface PreferencesEraser {
  remove(userId: string): Promise<void>;
}

const EMPTY: Preferences = { theme: null, language: null, premium: { active: false, plan: null, since: null } };

function clone(p: Preferences): Preferences {
  return { theme: p.theme, language: p.language, premium: { ...p.premium } };
}

/** Em memória: usado nos testes e quando MONGO_URL não está definido (some ao reiniciar a API). */
export class MemoryPreferencesStore implements PreferencesStore {
  private readonly docs = new Map<string, Preferences>();

  async get(userId: string) {
    return clone(this.docs.get(userId) ?? EMPTY);
  }

  async setTheme(userId: string, theme: Theme) {
    const next = { ...(await this.get(userId)), theme };
    this.docs.set(userId, next);
    return clone(next);
  }

  async setLanguage(userId: string, language: Language) {
    const next = { ...(await this.get(userId)), language };
    this.docs.set(userId, next);
    return clone(next);
  }

  async subscribe(userId: string, plan: Plan, now: Date) {
    const next = { ...(await this.get(userId)), premium: { active: true, plan, since: now.toISOString() } };
    this.docs.set(userId, next);
    return clone(next);
  }

  async cancel(userId: string) {
    const next = { ...(await this.get(userId)), premium: { active: false, plan: null, since: null } };
    this.docs.set(userId, next);
    return clone(next);
  }

  async remove(userId: string) {
    this.docs.delete(userId);
  }

  async close() {}
}

interface PreferencesDoc {
  _id: string;
  theme?: Theme;
  language?: Language;
  premium?: { active: boolean; plan: Plan | null; since: Date | null };
  updatedAt: Date;
}

function fromDoc(doc: PreferencesDoc | null): Preferences {
  if (!doc) return clone(EMPTY);
  return {
    theme: doc.theme ?? null,
    language: doc.language ?? null,
    premium: {
      active: doc.premium?.active ?? false,
      plan: doc.premium?.plan ?? null,
      since: doc.premium?.since ? doc.premium.since.toISOString() : null,
    },
  };
}

export class MongoPreferencesStore implements PreferencesStore {
  private constructor(
    private readonly client: MongoClient,
    private readonly col: Collection<PreferencesDoc>,
  ) {}

  static async connect(url: string, dbName: string) {
    const client = new MongoClient(url, { serverSelectionTimeoutMS: 5_000 });
    await client.connect();
    return new MongoPreferencesStore(client, client.db(dbName).collection<PreferencesDoc>('preferences'));
  }

  private async upsert(userId: string, set: Partial<PreferencesDoc>) {
    const doc = await this.col.findOneAndUpdate(
      { _id: userId },
      { $set: { ...set, updatedAt: new Date() } },
      { upsert: true, returnDocument: 'after' },
    );
    return fromDoc(doc);
  }

  async get(userId: string) {
    return fromDoc(await this.col.findOne({ _id: userId }));
  }

  setTheme(userId: string, theme: Theme) {
    return this.upsert(userId, { theme });
  }

  setLanguage(userId: string, language: Language) {
    return this.upsert(userId, { language });
  }

  subscribe(userId: string, plan: Plan, now: Date) {
    return this.upsert(userId, { premium: { active: true, plan, since: now } });
  }

  cancel(userId: string) {
    return this.upsert(userId, { premium: { active: false, plan: null, since: null } });
  }

  async remove(userId: string) {
    await this.col.deleteOne({ _id: userId });
  }

  async close() {
    await this.client.close();
  }
}
