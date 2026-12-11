import crypto from 'node:crypto';
import svgCaptcha from 'svg-captcha';
import { env } from '../config/env.js';
import { cache } from './cache.js';

interface AttemptRecord {
  count: number;
  firstAttemptAt: number;
}

const CAPTCHA_TTL_SECONDS = 300; // 5 minutos

export class LoginLimiter {
  private attemptKey(ip: string): string {
    return `login:attempts:${ip}`;
  }

  private banKey(ip: string): string {
    return `login:ban:${ip}`;
  }

  private captchaKey(id: string): string {
    return `login:captcha:${id}`;
  }

  isBanned(ip: string): boolean {
    if (env.BAN_THRESHOLD <= 0) return false;
    return cache.get<boolean>(this.banKey(ip)) === true;
  }

  requireCaptcha(ip: string): boolean {
    if (env.CAPTCHA_THRESHOLD < 0) return false;
    if (env.CAPTCHA_THRESHOLD === 0) return true;
    const record = cache.get<AttemptRecord>(this.attemptKey(ip));
    return (record?.count ?? 0) >= env.CAPTCHA_THRESHOLD;
  }

  recordFailedAttempt(ip: string): { attempts: number; banned: boolean; needCaptcha: boolean } {
    const windowSec = env.ATTEMPTS_WINDOW_MINUTES * 60;
    const existing = cache.get<AttemptRecord>(this.attemptKey(ip));
    const count = (existing?.count ?? 0) + 1;
    cache.set<AttemptRecord>(
      this.attemptKey(ip),
      { count, firstAttemptAt: existing?.firstAttemptAt ?? Date.now() },
      windowSec,
    );

    let banned = false;
    if (env.BAN_THRESHOLD > 0 && count >= env.BAN_THRESHOLD) {
      cache.set<boolean>(this.banKey(ip), true, env.BAN_DURATION_MINUTES * 60);
      banned = true;
    }

    return {
      attempts: count,
      banned,
      needCaptcha: this.requireCaptcha(ip),
    };
  }

  clearAttempts(ip: string): void {
    cache.delete(this.attemptKey(ip));
  }

  generateCaptcha(): { id: string; svg: string; b64: string } {
    const captcha = svgCaptcha.create({
      size: 4,
      noise: 2,
      color: true,
      background: '#f4f4f5',
      ignoreChars: '0oO1ilI',
    });

    const id = crypto.randomUUID();
    cache.set<string>(this.captchaKey(id), captcha.text.toLowerCase(), CAPTCHA_TTL_SECONDS);

    const b64 = `data:image/svg+xml;base64,${Buffer.from(captcha.data).toString('base64')}`;
    return { id, svg: captcha.data, b64 };
  }

  verifyCaptcha(id: string, answer: string): boolean {
    if (!id || !answer) return false;
    const stored = cache.get<string>(this.captchaKey(id));
    cache.delete(this.captchaKey(id)); // Un solo uso
    if (!stored) return false;
    return stored === answer.trim().toLowerCase();
  }
}

export const loginLimiter = new LoginLimiter();
