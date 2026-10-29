import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedActor, BoardAction } from '../../src/authorization/contracts.js';
import { isBoardAction } from '../../src/authorization/policy.js';
import { BoardAuthorizationError, createBoardAuthorization } from '../../src/authorization/service.js';
import { fixtureReaders, routeFixture, targetFor } from './fixtures.js';

const featurePath = fileURLToPath(new URL('../../../../docs/features/phan_quyen_guard.feature', import.meta.url));
const newId = IdGenerator.incrementing();
const document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(readFileSync(featurePath, 'utf8'));
const scenarios = compile(document, featurePath, newId);

describe('phan_quyen_guard.feature: every compiled example executes its actual steps using fixtures', () => {
  it('has at least three scenarios and no skipped/pending scenario tags', () => {
    expect(scenarios.length).toBeGreaterThanOrEqual(3);
    for (const scenario of scenarios) {
      expect(scenario.steps.length).toBeGreaterThan(0);
      expect(scenario.tags.some(tag => /@(skip|pending|ignore)/i.test(tag.name))).toBe(false);
    }
  });
  it.each(scenarios)('$name', async scenario => {
    let actor: AuthenticatedActor | null = null;
    let role: string | null = null;
    let board = 'board-a';
    let status: number | undefined;
    let operation = vi.fn(async () => ({ written: true }));
    for (const step of scenario.steps) {
      const text = step.text;
      let match: RegExpMatchArray | null;
      if ((match = text.match(/^actor có role "([^"]+)" trên Board "([^"]+)"$/))) {
        actor = { userId: 'user-1' }; role = match[1]; board = match[2];
      } else if (text === 'actor đã xác thực nhưng không có membership trên Board') {
        actor = { userId: 'user-1' }; role = null;
      } else if (text === 'không có actor đã xác thực') {
        actor = null;
      } else if ((match = text.match(/^gọi service với action "([^"]+)" trên tài nguyên mặc định$/))) {
        const action = match[1];
        if (!isBoardAction(action)) throw new Error(`Unsupported feature action: ${action}`);
        try {
          await createBoardAuthorization(fixtureReaders(role, board)).runAuthorized({ actor, action, target: targetFor(action) }, operation);
          status = 200;
        } catch (error) {
          if (!(error instanceof BoardAuthorizationError)) throw error;
          status = error.statusCode;
        }
      } else if ((match = text.match(/^gọi API fixture với action "([^"]+)" và tài nguyên "([^"]+)" qua Board "([^"]+)"$/))) {
        const [, rawAction, resource, routeBoard] = match;
        const action = rawAction as BoardAction;
        const fixture = routeFixture(fixtureReaders(role, board), actor);
        operation = fixture.write;
        try {
          const request = action === 'card.update' ? { method: 'PATCH' as const, url: `/boards/${routeBoard}/cards/${resource}` }
            : action === 'list.update' ? { method: 'PATCH' as const, url: `/boards/${routeBoard}/lists/${resource}` }
            : action === 'card.create' ? { method: 'POST' as const, url: `/boards/${routeBoard}/lists/${resource}/cards` }
            : action === 'board.delete' ? { method: 'DELETE' as const, url: `/boards/${routeBoard}` } : null;
          if (!request) throw new Error(`No fixture route for action: ${rawAction}`);
          status = (await fixture.app.inject(request)).statusCode;
        } finally { await fixture.app.close(); }
      } else if ((match = text.match(/^kết quả là (\d+)$/))) {
        expect(status).toBe(Number(match[1]));
      } else if ((match = text.match(/^callback nghiệp vụ được gọi (\d+) lần$/))) {
        expect(operation).toHaveBeenCalledTimes(Number(match[1]));
      } else {
        // A new or misspelled step fails the suite; nothing is silently skipped.
        throw new Error(`Unmapped Gherkin step: ${text}`);
      }
    }
  });
});
