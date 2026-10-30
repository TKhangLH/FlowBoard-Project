import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import { describe, expect, it } from 'vitest';
import { FeatureWorld } from './gherkin.world.js';

const featurePath = fileURLToPath(new URL('../../../../docs/features/phan_quyen.feature', import.meta.url));
const newId = IdGenerator.incrementing();
const document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(readFileSync(featurePath, 'utf8'));
const scenarios = compile(document, featurePath, newId);

describe('official phan_quyen.feature: production HTTP/auth/service with fixture storage', () => {
  it('executes all eight scenarios with all nine Background steps, without ignored tags', () => {
    expect(scenarios).toHaveLength(8);
    const background = document.feature!.children.find(child => child.background)?.background;
    expect(background?.steps).toHaveLength(9);
    for (const scenario of scenarios) {
      expect(scenario.tags.some(tag => /@(skip|pending|ignore)/i.test(tag.name))).toBe(false);
      expect(scenario.steps.slice(0, 9).map(step => step.text)).toEqual(background!.steps.map(step => step.text));
      expect(scenario.steps.length).toBeGreaterThan(9);
    }
  });
  it.each(scenarios)('$name', async scenario => {
    const world = await new FeatureWorld().init();
    try {
      for (const [index, step] of scenario.steps.entries()) {
        try {
          if (step.argument) throw new Error(`Unsupported Gherkin step argument: ${step.text}`);
          await world.step(step.text);
        }
        catch (error) { throw new Error(`${scenario.name}, step ${index + 1}: ${step.text}`, { cause: error }); }
      }
    } finally { await world.app.close(); }
  });
  it('fails explicitly for unknown steps, actions and trailing unsupported text', async () => {
    const world = new FeatureWorld();
    await expect(world.step('Một step chưa hỗ trợ')).rejects.toThrow('Unmapped Gherkin step');
    await expect(world.action('Admin User', 'hành động mới', '')).rejects.toThrow('Unmapped Gherkin action');
    await expect(world.action('Admin User', "xóa Card 'Example'", ' chưa hỗ trợ')).rejects.toThrow('Unmapped Gherkin action');
  });
});
