import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { config } from 'dotenv';
import { resolve } from 'path';

config({ path: resolve(process.cwd(), '.env') });
config({ path: resolve(process.cwd(), '../../.env') });

async function run() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Không tìm thấy biến môi trường DATABASE_URL trong tệp .env');
  }

  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 10000,
    ssl: { rejectUnauthorized: false },
  });

  try {
    console.log('Đang kết nối và nạp bảng vào database...');
    await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
    console.log('Đã nạp toàn bộ cấu trúc bảng thành công.');
  } finally {
    await pool.end();
  }
}

run().catch((err) => {
  console.error('Chi tiết lỗi thực tế:', err);
  process.exitCode = 1;
});