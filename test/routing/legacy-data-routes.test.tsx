import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AppGate } from '../../src/features/auth/AppGate';

const auth = vi.hoisted(() => ({ isAuthenticated: false, isLoading: false }));
vi.mock('../../src/features/supabase/SupabaseAuthContext', () => ({
  useSupabaseAuth: () => auth,
}));

const APP = readFileSync(resolve('src/App.tsx'), 'utf8');
const sourceFile = (source: string) =>
  ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

function routeElement(source: string, path: string): ts.Expression {
  let result: ts.Expression | undefined;
  const file = sourceFile(source);
  function visit(node: ts.Node) {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(file) === 'Route') {
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
      const routePath = attrs.find((a) => a.name.getText(file) === 'path')?.initializer;
      const element = attrs.find((a) => a.name.getText(file) === 'element')?.initializer;
      if (routePath && ts.isStringLiteral(routePath) && routePath.text === path &&
          element && ts.isJsxExpression(element)) result = element.expression;
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!result) throw new Error('Route element missing: ' + path);
  return result;
}

function hasOuterAppGate(expression: ts.Expression): boolean {
  return ts.isJsxElement(expression) &&
    expression.openingElement.tagName.getText() === 'AppGate';
}

describe('AP-05 legacy data routes', () => {
  it('redirects /workflows to its canonical route while preserving search', () => {
    const element = routeElement(APP, '/workflows');
    expect(ts.isJsxSelfClosingElement(element)).toBe(true);
    if (!ts.isJsxSelfClosingElement(element)) throw new Error('Expected Navigate');
    expect(element.tagName.getText()).toBe('Navigate');
    const attrs = element.attributes.properties.filter(ts.isJsxAttribute);
    expect(attrs.some((a) => a.name.getText() === 'replace' && !a.initializer)).toBe(true);
    const to = attrs.find((a) => a.name.getText() === 'to')?.initializer;
    if (!to || !ts.isJsxExpression(to) || !to.expression ||
        !ts.isCallExpression(to.expression)) throw new Error('Expected withSearch');
    expect(to.expression.expression.getText()).toBe('withSearch');
    expect(to.expression.arguments[0].getText()).toBe("'/app/workflows'");
    expect(hasOuterAppGate(routeElement(APP, '/app/workflows'))).toBe(true);
  });

  it.each(['/market-gaps', '/outreach'])('%s uses the central login gate', (path) => {
    expect(hasOuterAppGate(routeElement(APP, path))).toBe(true);
  });

  it.each([
    'src/features/workflows/WorkflowsView.tsx',
    'src/features/market/MarketGapsView.tsx',
    'src/features/outreach/OutreachView.tsx',
  ])('retains the existing view-level guard in %s', (path) => {
    expect(readFileSync(resolve(path), 'utf8')).toContain('<AuthGate>');
  });

  it('does not accept an unrelated gate or a comment as protection', () => {
    const fixture = '/* <AppGate> */ <><AppGate><Other /></AppGate>' +
      '<Route path="/outreach" element={<OutreachView />} /></>';
    expect(hasOuterAppGate(routeElement(fixture, '/outreach'))).toBe(false);
    expect(hasOuterAppGate(routeElement(
      '<Route path="/outreach" element={<OutreachView />} />', '/outreach',
    ))).toBe(false);
  });
});

function ReturnLocation() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function mountGate(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<AppGate><div data-testid="private-view">Private</div></AppGate>} />
        <Route path="/welcome" element={<ReturnLocation />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  auth.isAuthenticated = false;
  auth.isLoading = false;
});

describe('AP-05 login round-trip', () => {
  it.each([
    '/app/workflows?tab=history',
    '/market-gaps?industry=glas',
    '/outreach?gap_id=sample',
  ])('blocks anonymous rendering and retains next for %s', (path) => {
    mountGate(path);
    expect(screen.queryByTestId('private-view')).toBeNull();
    const location = screen.getByTestId('location').textContent ?? '';
    expect(location.startsWith('/welcome?next=')).toBe(true);
    expect(new URLSearchParams(location.slice(location.indexOf('?'))).get('next')).toBe(path);
  });

  it('does not render a private view while auth is loading', () => {
    auth.isLoading = true;
    mountGate('/outreach');
    expect(screen.queryByTestId('private-view')).toBeNull();
    expect(screen.queryByTestId('location')).toBeNull();
  });

  it('retains access for an authenticated session', () => {
    auth.isAuthenticated = true;
    mountGate('/outreach');
    expect(screen.getByTestId('private-view')).toBeTruthy();
  });
});
