import { readFileSync, readdirSync } from 'node:fs';
import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import { expect, it } from 'vitest';

const directory = new URL('../../../docs/features/', import.meta.url);
const featureFiles = readdirSync(directory).filter(name => name.endsWith('.feature')).sort();

it.each(featureFiles)('parses the Gherkin specification %s', file => {
  const source = readFileSync(new URL(file, directory), 'utf8').replace(/^\uFEFF/, '');
  const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher());
  const document = parser.parse(source);
  expect(document.feature?.children.some(child => child.scenario)).toBe(true);
});
