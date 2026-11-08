import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

const ARGON2ID_OPTIONS: argon2.HashOptions = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
  hashLength: 32,
};

export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 256;

@Injectable()
export class PasswordService {
  private readonly dummyPasswordHash = argon2.hash(
    randomBytes(32).toString('base64url'),
    ARGON2ID_OPTIONS,
  );

  async hash(password: string): Promise<string> {
    const length = Array.from(password).length;
    if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH) {
      throw new RangeError('Password length is outside the accepted limits.');
    }

    return argon2.hash(password, ARGON2ID_OPTIONS);
  }

  verify(passwordHash: string, password: string): Promise<boolean> {
    return this.verifyWithHash(passwordHash, password);
  }

  async verifyAccountPassword(
    passwordHash: string | undefined,
    password: string,
  ): Promise<boolean> {
    const hash = passwordHash ?? (await this.dummyPasswordHash);
    const matches = await this.verifyWithHash(hash, password);
    return Boolean(passwordHash) && matches;
  }

  private verifyWithHash(
    passwordHash: string,
    password: string,
  ): Promise<boolean> {
    return argon2.verify(passwordHash, password);
  }
}
