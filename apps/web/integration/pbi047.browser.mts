import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { chromium, type Browser, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { buildApp } from '../../api/src/app.js';
import { readConfig } from '../../api/src/config.js';
import { createRepository } from '../../api/src/db/repository.js';
import { createWorkspaceRepository } from '../../api/src/repository.js';
import { createBoardRepository } from '../../api/src/boards/board.repository.js';
import { createPostgresBoardViewConfigRepository } from '../../api/src/boards/view-configs.repository.js';
import { createBoardOperationsRepository } from '../../api/src/authorization/operations.repository.js';
import { createDbBoardReaders } from '../../api/src/authorization/repository.js';
import { createCardPostgresRepository } from '../../api/src/cards/card.repository.js';
import { createCardAssigneePostgresRepository } from '../../api/src/cards/card.assignees.repository.js';
import { createArchivedItemsReader, createCardListReader } from '../../api/src/cards/card-list.js';
import { createActivityRepository } from '../../api/src/activities/activity.repository.js';
import { createCommentPostgresRepository } from '../../api/src/comments/comment.repository.js';
import { createLabelRepository } from '../../api/src/labels/label.repository.js';
import { createChecklistPostgresRepository } from '../../api/src/checklists/checklist.repository.js';
import { createAttachmentRepository } from '../../api/src/attachments/repository.js';
import { createAttachmentService } from '../../api/src/attachments/service.js';
import { LocalStorageProvider } from '../../api/src/attachments/storage.js';
import { createInAppNotificationRepository } from '../../api/src/notifications/repository.js';
import { createInAppNotificationService } from '../../api/src/notifications/service.js';
import { createEmailNotificationRepository } from '../../api/src/email-notifications/repository.js';
import { createEmailNotificationService } from '../../api/src/email-notifications/service.js';
import { readEmailConfig } from '../../api/src/email/config.js';
import { createEmailQueue } from '../../api/src/email/queue.js';
import { createEmailService } from '../../api/src/email/service.js';
import { createInvitationService } from '../../api/src/invitations/service.js';
import { assertSearchDatabaseReady, createSearchRepository } from '../../api/src/search/repository.js';
import { createCurrentTable } from '../../api/tests/invitation.ddl.fixture.js';
import { requirePbi047Database } from '../../api/tests/pbi047-disposable-guard.js';
import { users, refreshTokens, loginAttempts, workspaces, workspaceMembers, boards, boardMembers, lists, cards } from '../../api/src/db/schema.js';

// Optional in the general API suite; the explicit --browser launcher sets the
// disposable guard and runs every case. Never point this at an external DB.
describe.skipIf(process.env.PBI047_ALLOW_DISPOSABLE !== 'true')('PBI-047 FE → HTTP → PostgreSQL + visual QA', () => {
  let pool: pg.Pool, app: Awaited<ReturnType<typeof buildApp>>, vite: ViteDevServer, browser: Browser;
  let base: string;
  const actor = randomUUID(), other = randomUUID(), workspace = randomUUID();
  const board = randomUUID(), second = randomUUID(), hidden = randomUUID(), archived = randomUUID();
  const list = randomUUID(), otherList = randomUUID(), hiddenList = randomUUID(), archivedList = randomUUID();
  const card = randomUUID(), secondCard = randomUUID();
  const description = '# Thiết kế Markdown\n\n' + 'Nội dung mô tả đã lưu. '.repeat(16) + '\n\nKẾT THÚC MÔ TẢ ĐẦY ĐỦ';
  const evidence = resolve('../../docs/qa/pbi-047');
  const observations: object[] = [];
  let refreshCount = 0;
  let failSearch = false, delaySearch = false;

  beforeAll(async () => {
    const guard = requirePbi047Database(process.env);
    pool = new pg.Pool({ connectionString: guard.connectionString, ssl: false, max: 10 });
    expect((await pool.query('SELECT run_id FROM pbi047_disposable_marker')).rows).toEqual([{ run_id: guard.runId }]);
    expect((await pool.query('SHOW cluster_name')).rows[0].cluster_name).toBe(`flowboard_pbi047_${guard.runId}`);
    for (const table of [users, refreshTokens, loginAttempts]) await createCurrentTable(pool, table);
    for (const migration of ['0002_workspace', '0003_board_children_schema', '0004_card_due_date',
      '0005_gigantic_bucky', '0006_views_schema_and_indexes', '0007_email_jobs', '0008_invitations',
      '0009_board_archive', '0012_comment_mentions', '0013_email_notifications', '0014_card_attachments',
      '0015_in_app_notifications', '0016_view_types_and_user_board_view_configs', '0018_avatar_cleanup_jobs']) {
      await pool.query(await readFile(new URL(`../../api/drizzle/${migration}.sql`, import.meta.url), 'utf8'));
    }
    await expect(assertSearchDatabaseReady(pool)).rejects.toThrow('Apply migration 0015');
    await pool.query(await readFile(new URL('../../api/drizzle/0015_global_search.sql', import.meta.url), 'utf8'));
    await assertSearchDatabaseReady(pool);
    const db = drizzle(pool);
    await db.insert(users).values([actor, other].map((id, i) => ({ id, fullName: `QA Synthetic ${i}`,
      email: `qa${i}@example.invalid`, passwordHash: 'synthetic', emailVerifiedAt: new Date() })));
    await db.insert(workspaces).values({ id: workspace, ownerId: actor, slug: 'qa-synthetic', name: 'QA Workspace' });
    await db.insert(workspaceMembers).values([{ workspaceId: workspace, userId: actor, role: 'OWNER' },
      { workspaceId: workspace, userId: other, role: 'MEMBER' }]);
    await db.insert(boards).values([board, second, hidden, archived].map((id, i) => ({ id, workspaceId: workspace,
      name: ['Thiết kế Đăng nhập QA', 'Sprint QA khác', 'Thiết kế riêng tư QA', 'Thiết kế lưu trữ QA'][i], isArchived: i === 3 })));
    await db.insert(boardMembers).values([board, second, archived].map(boardId => ({ boardId, userId: actor, role: 'Admin' })));
    await db.insert(lists).values([{ id: list, boardId: board, title: 'Cần làm', position: 0 },
      { id: otherList, boardId: second, title: 'Đang làm', position: 0 },
      { id: hiddenList, boardId: hidden, title: 'Riêng tư', position: 0 },
      { id: archivedList, boardId: board, title: 'Đã lưu trữ', position: 1, isArchived: true }]);
    await db.insert(cards).values([{ id: card, listId: list, title: 'Thiết kế Đăng nhập QA', description, position: 'a0', dueDate: new Date() },
      { id: secondCard, listId: otherList, title: 'Thẻ Sprint QA khác', position: 'a0' },
      { listId: hiddenList, title: 'Thiết kế riêng tư', position: 'a0' },
      { listId: archivedList, title: 'Thiết kế trong List lưu trữ', position: 'a0' },
      { listId: list, title: 'Thiết kế Card lưu trữ', position: 'z0', isArchived: true },
      ...Array.from({ length: 24 }, (_, i) => ({ listId: list, title: `Thiết kế phân trang ${String(i).padStart(2, '0')}`, position: `b${i}` }))]);
    const settings = readConfig({ NODE_ENV: 'test', DATABASE_URL: guard.connectionString,
      JWT_SECRET: randomBytes(48).toString('hex'), AUTH_ALLOWED_ORIGINS: 'http://127.0.0.1:4179' });
    const mail = readEmailConfig({ NODE_ENV: 'test', SMTP_HOST: '127.0.0.1', MAIL_FROM: 'qa@example.invalid',
      EMAIL_APP_URL: 'http://127.0.0.1:4179', EMAIL_PAYLOAD_KEY: randomBytes(32).toString('base64') });
    const emailService = createEmailService(createEmailQueue(pool, mail), mail);
    const notifications = createInAppNotificationService({ repo: createInAppNotificationRepository(pool) });
    // Storage stays inside the disposable directory; no SMTP worker is started.
    const directory = (await pool.query("SELECT current_setting('data_directory') AS directory")).rows[0].directory;
    const storage = new LocalStorageProvider(resolve(directory, '../files'), 'http://127.0.0.1:4179');
    app = await buildApp({ config: settings, repo: createRepository(pool),
      passwords: { hash: async () => 'synthetic', verify: async (value, stored) => stored === 'synthetic' && value === 'Synthetic-QA-123!' },
      searchRepo: createSearchRepository(pool), workspaceRepo: createWorkspaceRepository(db), boardRepo: createBoardRepository(db),
      boardOperationsRepo: createBoardOperationsRepository(pool), boardViewConfigRepo: createPostgresBoardViewConfigRepository(pool),
      cardRepo: createCardPostgresRepository(pool), readCards: createCardListReader(pool), readArchivedItems: createArchivedItemsReader(pool),
      cardAssigneeRepo: createCardAssigneePostgresRepository(pool),
      activityRepo: createActivityRepository(pool), boardRoleReader: createDbBoardReaders(pool).roles,
      labelRepo: createLabelRepository(db), checklistRepo: createChecklistPostgresRepository(pool), commentRepo: createCommentPostgresRepository(pool),
      attachmentService: createAttachmentService(createAttachmentRepository(pool), storage), localAttachmentStorage: storage,
      invitationService: createInvitationService(pool, mail), inAppNotificationService: notifications,
      emailNotificationService: createEmailNotificationService({ repo: createEmailNotificationRepository(pool), emailService }),
    });
    app.addHook('onRequest', async (request, reply) => {
      if (request.headers.authorization === 'Bearer synthetic-expired') await new Promise(done => setTimeout(done, 800));
      if (request.url === '/api/auth/refresh') refreshCount++;
      if (request.url.startsWith('/api/search?')) {
        if (delaySearch) await new Promise(done => setTimeout(done, 800));
        if (failSearch) return reply.code(503).send({ error: { code: 'QA_CONTROLLED', message: 'Synthetic failure' } });
      }
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('Loopback listener missing');
    const target = `http://127.0.0.1:${address.port}`;
    vite = await createServer({ root: resolve('../web'), configFile: resolve('../web/vite.config.ts'),
      envDir: false, server: { host: '127.0.0.1', port: 4179, strictPort: true,
        proxy: { '/api': { target, changeOrigin: true }, '/ws': { target, ws: true }, '/files': { target } } } });
    await vite.listen();
    base = 'http://127.0.0.1:4179';
    const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
    browser = await chromium.launch({ headless: true, executablePath: existsSync(chrome) ? chrome : existsSync(edge) ? edge : undefined });
    await mkdir(evidence, { recursive: true });
  }, 60000);
  afterAll(async () => {
    await browser?.close(); await vite?.close(); await app?.close(); await pool?.end();
    if (observations.length) await writeFile(resolve(evidence, 'observations.json'), JSON.stringify(observations, null, 2));
  }, 20000);

  async function login(page: Page, index = 0) {
    await page.goto(base);
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(`qa${index}@example.invalid`);
    await page.getByRole('textbox', { name: 'Mật khẩu', exact: true }).fill('Synthetic-QA-123!');
    const authenticated = page.waitForResponse(r => r.url().endsWith('/api/auth/login'));
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    expect((await authenticated).status()).toBe(200);
    await page.getByRole('heading', { name: 'Không gian làm việc', exact: true }).waitFor();
  }
  async function query(page: Page, value: string) {
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    const trigger = page.getByRole('button', { name: 'Mở tìm kiếm toàn hệ thống' });
    if (await trigger.isVisible()) await trigger.click();
    const input = page.getByRole('combobox', { name: 'Tìm kiếm toàn hệ thống', exact: true });
    await input.fill(value);
    return input;
  }
  async function search(page: Page, value: string, total: number) {
    const response = page.waitForResponse(r => r.url().includes('/api/search?') && r.status() === 200);
    await query(page, value);
    const data = (await (await response).json()).data;
    expect(data.pagination.total, `HTTP total for ${value}`).toBe(total);
    await page.getByRole('status').filter({ hasText: `${total} kết quả` }).waitFor();
    expect(new URL(page.url()).searchParams.has('data')).toBe(false);
    return data;
  }
  async function newPage(width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'dark' });
    context.setDefaultTimeout(8000);
    context.setDefaultNavigationTimeout(30000);
    return context.newPage();
  }
  async function closeCard(page: Page) {
    await page.getByRole('dialog').getByRole('button', { name: 'Đóng cửa sổ', exact: true }).click();
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await page.getByRole('tablist', { name: 'Chế độ xem Board' }).waitFor();
  }

  it('real browser normalizes queries, paginates combined results, and validates input before HTTP', async () => {
    const page = await newPage();
    try {
      await login(page);
      for (const q of ['thiet ke', 'THIẾT KẾ', 'thiết kế'.normalize('NFD'), '  thiet ke  ']) {
        const data = await search(page, q, 26);
        expect(data.items).toHaveLength(20);
        expect(data.items.some((item: { boardId: string }) => [String(hidden), String(archived)].includes(item.boardId))).toBe(false);
      }
      await search(page, 'ĐĂNG NHẬP', 2);
      await search(page, 'dang nhap', 2);
      await search(page, 'kết thúc mô tả', 1);
      const first = await search(page, 'thiet ke', 26);
      const next = page.waitForResponse(r => r.url().includes('page=2') && r.url().includes('/api/search?'));
      await page.getByRole('button', { name: 'Tải thêm', exact: true }).click();
      const secondPage = (await (await next).json()).data;
      expect(secondPage.pagination).toEqual({ page: 2, limit: 20, total: 26, totalPages: 2 });
      expect(new Set([...first.items, ...secondPage.items].map(item => `${item.type}:${item.id}`)).size).toBe(26);
      expect(await page.getByRole('option').count()).toBe(26);
      let calls = 0;
      page.on('request', r => { if (r.url().includes('/api/search?')) calls++; });
      for (const value of [' ', 'x', 'x'.repeat(101)]) {
        await query(page, value);
        await page.waitForTimeout(350);
        expect(await page.getByRole('option').count()).toBe(0);
      }
      expect(calls).toBe(0);
    } finally { await page.context().close(); }
  }, 45000);

  it('real browser honors Admin/Member/Observer and clears results across logout/account change', async () => {
    const page = await newPage();
    try {
      await login(page);
      for (const role of ['Admin', 'Member', 'Observer']) {
        await pool.query('UPDATE board_members SET role=$1 WHERE user_id=$2', [role, actor]);
        await search(page, `thiet ke${role === 'Member' ? ' ' : ''}`, 26);
        await query(page, '');
      }
      await query(page, '');
      await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).waitFor();
      expect(await page.getByRole('option').count()).toBe(0);
      await login(page, 1);
      await query(page, 'thiet ke');
      await page.getByText('Không tìm thấy kết quả.', { exact: true }).waitFor();
      expect(await page.getByRole('option').count()).toBe(0);
    } finally {
      await pool.query("UPDATE board_members SET role='Admin' WHERE user_id=$1", [actor]);
      await page.context().close();
    }
  }, 30000);

  it('real Board/Card navigation hydrates uncached boards and full description, Back/Forward/reload and unavailable destinations', async () => {
    const page = await newPage();
    try {
      await login(page);
      await search(page, 'kết thúc mô tả', 1);
      await page.getByRole('option').click();
      const modal = page.getByRole('dialog', { name: 'Chi tiết thẻ: Thiết kế Đăng nhập QA', exact: true });
      await modal.waitFor();
      await modal.getByText('KẾT THÚC MÔ TẢ ĐẦY ĐỦ', { exact: false }).waitFor();
      await page.goBack(); await page.getByRole('heading', { name: 'Không gian làm việc', exact: true }).waitFor();
      await page.goForward(); await modal.waitFor();
      await page.reload(); await modal.waitFor();
      await closeCard(page);
      expect(new URL(page.url()).searchParams.has('cardId')).toBe(false);
      await search(page, 'phân trang 00', 1);
      await page.getByRole('option').click();
      const sameBoard = page.getByRole('dialog', { name: 'Chi tiết thẻ: Thiết kế phân trang 00', exact: true });
      await sameBoard.waitFor();
      expect(new URL(page.url()).pathname).toBe(`/boards/${board}`);
      await closeCard(page);
      await search(page, 'Sprint QA khác', 2);
      await page.getByRole('option').filter({ hasText: 'Thẻ Sprint QA khác' }).click();
      await page.getByRole('dialog', { name: 'Chi tiết thẻ: Thẻ Sprint QA khác', exact: true }).waitFor();
      expect(new URL(page.url()).pathname).toBe(`/boards/${second}`);
      await pool.query('UPDATE cards SET is_archived=true WHERE id=$1', [secondCard]);
      await page.reload();
      await page.getByText('Không thể mở thẻ này. Thẻ có thể đã được lưu trữ hoặc xóa.', { exact: true }).waitFor();
      // The URL still targets the unavailable Card. Return to its Board before
      // searching again, so the test never attempts to type behind a modal.
      await page.goto(`${base}/boards/${second}`);
      await page.getByRole('tablist', { name: 'Chế độ xem Board' }).waitFor();
      await pool.query('UPDATE cards SET is_archived=false WHERE id=$1', [secondCard]);
      await search(page, 'Sprint QA khác', 2);
      await pool.query('DELETE FROM cards WHERE id=$1', [secondCard]);
      await page.getByRole('option').filter({ hasText: 'Thẻ Sprint QA khác' }).click();
      await page.getByText('Không thể mở thẻ này. Thẻ có thể đã được lưu trữ hoặc xóa.', { exact: true }).waitFor();
      await pool.query('DELETE FROM board_members WHERE board_id=$1 AND user_id=$2', [second, actor]);
      await page.reload();
      await page.getByRole('alert').waitFor();
      expect(await page.getByRole('dialog').count()).toBe(0);
    } catch (error) {
      await page.screenshot({ path: resolve(evidence, 'navigation-failure.png') });
      console.log('Navigation alerts:', await page.getByRole('alert').allTextContents());
      console.log('Synthetic destination state:', (await pool.query('SELECT title,is_archived FROM cards WHERE id=$1', [secondCard])).rows);
      throw error;
    } finally {
      await pool.query("INSERT INTO cards(id,list_id,title,position) VALUES($1,$2,'Thẻ Sprint QA khác','a0') ON CONFLICT DO NOTHING", [secondCard, otherList]);
      await pool.query('UPDATE cards SET is_archived=false WHERE id=$1', [secondCard]);
      await pool.query("INSERT INTO board_members(board_id,user_id,role) VALUES($1,$2,'Admin') ON CONFLICT DO NOTHING", [second, actor]);
      await page.context().close();
    }
  }, 45000);

  it('controlled server delay/failure: stale requests, loading, error/retry, no mock fallback', async () => {
    const page = await newPage();
    try {
      await login(page); delaySearch = true;
      const started = page.waitForRequest(r => r.url().includes('/api/search?'));
      await query(page, 'thiet ke'); await started;
      await page.getByText('Đang tìm…', { exact: true }).waitFor();
      await page.screenshot({ path: resolve(evidence, 'controlled-loading.png') });
      const cancelled = page.waitForEvent('requestfailed', { predicate: request => request.url().includes('/api/search?') });
      await query(page, 'dang nhap');
      await cancelled;
      await page.getByRole('status').filter({ hasText: '2 kết quả' }).waitFor();
      expect(await page.getByRole('option').count()).toBe(2);
      delaySearch = false; failSearch = true;
      await query(page, 'loi kiem soat');
      await page.getByText('Không thể tìm kiếm. Vui lòng thử lại.', { exact: true }).waitFor();
      expect(await page.getByRole('option').count()).toBe(0);
      await page.screenshot({ path: resolve(evidence, 'controlled-error.png') });
      failSearch = false;
      await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
      await page.getByText('Không tìm thấy kết quả.', { exact: true }).waitFor();
      delaySearch = true;
      const pending = page.waitForRequest(request => request.url().includes('/api/search?'));
      await query(page, 'dang nhap'); await pending;
      const cancelledLogout = page.waitForEvent('requestfailed', { predicate: request => request.url().includes('/api/search?') });
      await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
      await cancelledLogout;
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).waitFor();
      expect(await page.getByRole('option').count()).toBe(0);
    } finally { delaySearch = false; failSearch = false; await page.context().close(); }
  }, 30000);

  it('real refresh cookie is shared when search and profile requests receive 401 concurrently', async () => {
    const page = await newPage();
    try {
      await login(page);
      // Expire only the synthetic browser access token; keep its real HTTP login
      // refresh cookie. No interception or replacement of fetch/search responses.
      await page.evaluate(() => {
        const raw = JSON.parse(localStorage.getItem('flowboard-auth-storage-v2')!);
        raw.state.token = 'synthetic-expired';
        localStorage.setItem('flowboard-auth-storage-v2', JSON.stringify(raw));
      });
      const before = refreshCount;
      await page.goto(`${base}/profile`);
      const response = page.waitForResponse(r => r.url().includes('/api/search?') && r.status() === 200);
      await query(page, 'thiet ke');
      await response;
      expect(refreshCount - before).toBe(1);
      expect(await page.getByRole('combobox').count()).toBe(1);
      expect(await page.getByRole('option').count()).toBe(20);
    } finally { await page.context().close(); }
  }, 30000);

  for (const width of [360, 1440]) for (const theme of ['light', 'dark']) {
    it(`visual QA ${width}px ${theme}: Workspace, search, four views, Card, invitation, profile/email, notifications`, async () => {
      const page = await newPage(width);
      const prefix = `${width}-${theme}`;
      const capture = async (name: string) => {
        await page.screenshot({ path: resolve(evidence, `${prefix}-${name}.png`), fullPage: true });
        observations.push({ viewport: width, theme, screen: name,
          overflow: await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth })),
          alerts: await page.getByRole('alert').allTextContents() });
      };
      try {
        await login(page);
        // Exercise ThemeToggle itself; do not inject CSS classes as a substitute.
        if (theme === 'light') await page.getByRole('button', { name: 'Chuyển sang chế độ sáng', exact: true }).click();
        expect(await page.evaluate(() => localStorage.getItem('fb-theme'))).toBe(theme);
        await capture('workspace');
        await search(page, 'thiet ke', 26);
        await capture('search');
        const bounds = await page.locator('.search-dropdown').boundingBox();
        expect(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width).toBe(true);
        await query(page, 'khong co ket qua');
        await page.getByText('Không tìm thấy kết quả.', { exact: true }).waitFor();
        await capture('search-empty');
        failSearch = true;
        await query(page, 'loi kiem soat');
        await page.getByText('Không thể tìm kiếm. Vui lòng thử lại.', { exact: true }).waitFor();
        await capture('search-error');
        failSearch = false; delaySearch = true;
        await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
        await page.getByText('Đang tìm…', { exact: true }).waitFor();
        await capture('search-loading');
        delaySearch = false;
        await page.getByText('Không tìm thấy kết quả.', { exact: true }).waitFor();
        await search(page, 'thiet ke', 26);
        await page.getByRole('combobox').press('ArrowDown');
        await page.getByRole('combobox').press('Enter');
        await page.getByRole('heading', { name: 'Thiết kế Đăng nhập QA', exact: true }).waitFor();
        for (const [tab, name] of [['Bảng', 'kanban'], ['Bảng dữ liệu', 'table'], ['Danh sách', 'list'], ['Lịch', 'calendar']]) {
          await page.getByRole('tab', { name: tab, exact: true }).click();
          await page.getByRole('tab', { name: tab, exact: true, selected: true }).waitFor({ state: 'visible' });
          await page.waitForTimeout(450);
          await capture(name);
        }
        await search(page, 'kết thúc mô tả', 1);
        await page.getByRole('option').click();
        const modal = page.getByRole('dialog', { name: 'Chi tiết thẻ: Thiết kế Đăng nhập QA', exact: true });
        await modal.waitFor();
        await modal.getByText('KẾT THÚC MÔ TẢ ĐẦY ĐỦ', { exact: false }).waitFor();
        await capture('card');
        const comment = modal.getByLabel('Viết bình luận', { exact: true });
        await comment.fill('@QA');
        await page.getByRole('listbox', { name: 'Thành viên Board' }).getByRole('option').first().waitFor();
        await capture('mention');
        await page.getByRole('listbox', { name: 'Thành viên Board' }).getByRole('option').first().click();
        await page.getByRole('listbox', { name: 'Thành viên Board' }).waitFor({ state: 'detached' });
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        await comment.press('End');
        await comment.pressSequentially(` ghi chú ${prefix}`);
        await comment.press('Escape');
        await modal.getByRole('button', { name: 'Lưu', exact: true }).click();
        await modal.getByRole('list', { name: 'Danh sách bình luận' }).getByText(`ghi chú ${prefix}`, { exact: false }).waitFor();
        const png = await page.evaluate(() => {
          const canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = 240;
          const drawing = canvas.getContext('2d')!; drawing.fillStyle = '#6366f1'; drawing.fillRect(0, 0, 480, 240);
          return canvas.toDataURL('image/png').split(',')[1];
        });
        const automatic = page.waitForEvent('filechooser', { timeout: 500 }).catch(() => null);
        await modal.getByRole('button', { name: 'Đính kèm', exact: true }).click();
        let chooser = await automatic;
        if (!chooser) {
          observations.push({ viewport: width, theme, defect: 'QA-ATTACH-01',
            actual: 'Sidebar Đính kèm shows the section without opening a chooser; continue via Thêm → Chọn tệp.' });
          await capture('attachment-sidebar');
          await modal.getByRole('region', { name: 'Tệp đính kèm' }).getByRole('button', { name: 'Thêm', exact: true }).click();
          const choose = page.waitForEvent('filechooser');
          await modal.getByRole('button', { name: 'Chọn tệp', exact: true }).click();
          chooser = await choose;
        }
        await chooser.setFiles({ name: `qa-${prefix}.png`, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
        await modal.getByText(`qa-${prefix}.png`, { exact: true }).waitFor();
        await capture('attachments');
        await modal.locator('aside').getByRole('button', { name: 'Ảnh bìa', exact: true }).click();
        await page.getByRole('button', { name: `Đặt qa-${prefix}.png làm ảnh bìa`, exact: true }).click();
        await modal.getByAltText('Ảnh bìa: Thiết kế Đăng nhập QA').waitFor();
        await capture('cover');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Control+k');
        expect(await modal.evaluate(el => el.contains(el.ownerDocument.activeElement))).toBe(true);
        await modal.getByRole('button', { name: 'Đóng cửa sổ', exact: true }).click();
        await page.getByRole('button', { name: 'Mời thành viên', exact: true }).click();
        await page.getByRole('dialog').waitFor();
        await capture('invitation');
        await page.keyboard.press('Escape');
        await page.goto(`${base}/profile`);
        await page.getByLabel('Tên hiển thị', { exact: true }).waitFor();
        await page.waitForTimeout(450); await capture('profile-email');
        await page.getByLabel('Tên hiển thị', { exact: true }).focus();
        await page.keyboard.press('Control+k');
        expect(await page.getByRole('combobox').evaluate(el => el === el.ownerDocument.activeElement)).toBe(true);
        await page.getByRole('combobox').press('Escape');
        await page.goto(`${base}/notifications`);
        await page.waitForTimeout(450); await capture('notifications');
      } catch (error) {
        await capture('failure');
        throw error;
      } finally { failSearch = false; delaySearch = false; await page.context().close(); }
    }, 60000);
  }
});
