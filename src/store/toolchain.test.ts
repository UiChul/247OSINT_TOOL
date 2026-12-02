import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

describe('toolchain', () => {
  it('node:sqlite 메모리 DB 에 표를 만들고 읽는다', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
    db.prepare('INSERT INTO t (name) VALUES (?)').run('a.example');
    const rows = db.prepare('SELECT id, name FROM t').all();
    db.close();
    expect(rows).toEqual([{ id: 1, name: 'a.example' }]);
  });

  it('zod 스키마로 파싱한다', () => {
    const schema = z.object({ id: z.string().min(1) });
    expect(schema.parse({ id: 'pub-0000000000000001' })).toEqual({ id: 'pub-0000000000000001' });
    expect(schema.safeParse({ id: '' }).success).toBe(false);
  });
});
