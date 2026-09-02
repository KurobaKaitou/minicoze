import { http } from 'msw';
import { db, skillResourceSeed } from '../data';
import { ok } from '../helpers';

export const miscHandlers = [
  http.get('/api/space/list', () => ok(db.spaces)),

  http.get('/api/skill/resources', () => ok(skillResourceSeed)),
];
