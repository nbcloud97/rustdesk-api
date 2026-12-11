import { z } from 'zod';

const booleanString = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return ['true', '1', 'yes', 'on'].includes(val.toLowerCase());
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(21114),
  TRUST_PROXY: booleanString.default(false),

  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL es obligatoria')
    .default('postgresql://rustdesk:rustdesk_secret@localhost:5432/rustdesk_api?schema=public'),

  APP_SECRET: z
    .string()
    .min(32, 'APP_SECRET debe tener al menos 32 caracteres')
    .default('dev-secret-no-usar-en-produccion-cambiar-por-64-caracteres-min'),
  TOKEN_EXPIRE_HOURS: z.coerce.number().int().min(1).default(168),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:21114'),

  CAPTCHA_THRESHOLD: z.coerce.number().int().default(3),
  BAN_THRESHOLD: z.coerce.number().int().min(0).default(10),
  BAN_DURATION_MINUTES: z.coerce.number().int().min(1).default(30),
  ATTEMPTS_WINDOW_MINUTES: z.coerce.number().int().min(1).default(10),

  ALLOW_REGISTER: booleanString.default(false),
  REGISTER_DEFAULT_STATUS: z.coerce.number().int().min(1).max(2).default(1),
  DISABLE_PWD_LOGIN: booleanString.default(false),

  RUSTDESK_ID_SERVER: z.string().default('localhost'),
  RUSTDESK_RELAY_SERVER: z.string().default('localhost'),
  RUSTDESK_API_SERVER: z.string().default('http://localhost:21114'),
  RUSTDESK_KEY: z.string().default(''),
  RUSTDESK_PERSONAL_AB: booleanString.default(true),
  RUSTDESK_WEB_CLIENT: booleanString.default(true),
  RUSTDESK_WEB_SSO: booleanString.default(true),
  RUSTDESK_CMD_HOST: z.string().default('127.0.0.1'),
  RUSTDESK_ID_CMD_PORT: z.coerce.number().int().min(1).max(65535).default(21115),
  RUSTDESK_RELAY_CMD_PORT: z.coerce.number().int().min(1).max(65535).default(21117),
  APP_VERSION: z.string().default('1.0.0'),

  // LDAP / Active Directory
  LDAP_ENABLE: booleanString.default(false),
  LDAP_URL: z.string().default(''),
  LDAP_TLS_VERIFY: booleanString.default(true),
  LDAP_BASE_DN: z.string().default(''),
  LDAP_BIND_DN: z.string().default(''),
  LDAP_BIND_PASSWORD: z.string().default(''),
  LDAP_USER_BASE_DN: z.string().default(''),
  LDAP_USER_FILTER: z.string().default('(cn=*)'),
  LDAP_USER_ATTR_USERNAME: z.string().default('uid'),
  LDAP_USER_ATTR_EMAIL: z.string().default('mail'),
  LDAP_USER_ATTR_FIRST_NAME: z.string().default('givenName'),
  LDAP_USER_ATTR_LAST_NAME: z.string().default('sn'),
  LDAP_USER_SYNC: booleanString.default(true),
  LDAP_ADMIN_GROUP: z.string().default(''),
  LDAP_ALLOW_GROUP: z.string().default(''),

  SHOW_SWAGGER: booleanString.default(true),
});

export type EnvConfig = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Error en variables de entorno:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env: EnvConfig = parsed.data;

export const corsOriginsList: string[] = env.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);
