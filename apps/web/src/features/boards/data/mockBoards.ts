import type { Board } from '../types/board.types'

export const MOCK_BOARDS: Board[] = [
  {
    id: 'board-mvp',
    name: 'FlowBoard MVP',
    workspaceId: 'ws-default-1',
    role: 'Admin',
    description: 'Bảng MVP đầu tiên của dự án FlowBoard',
    createdAt: '2026-10-25T08:00:00.000Z',
    lists: [
      {
        id: 'mvp-todo',
        title: 'Cần làm',
        cards: [
          { id: 'mvp-c1', title: 'Thiết kế giao diện Đăng nhập' },
          { id: 'mvp-c2', title: 'Dựng layout danh sách Board' },
          { id: 'mvp-c3', title: 'Viết tài liệu kịch bản BDD' },
        ],
      },
      {
        id: 'mvp-doing',
        title: 'Đang thực hiện',
        cards: [
          { id: 'mvp-c4', title: 'Dựng cột Kanban tĩnh' },
          { id: 'mvp-c5', title: 'Kiểm tra responsive trên mobile' },
        ],
      },
      {
        id: 'mvp-review',
        title: 'Chờ duyệt',
        cards: [{ id: 'mvp-c6', title: 'Rà soát module phân quyền' }],
      },
      {
        id: 'mvp-done',
        title: 'Hoàn thành',
        cards: [
          { id: 'mvp-c7', title: 'Khởi tạo dự án React + Vite' },
          { id: 'mvp-c8', title: 'Cấu hình Tailwind' },
        ],
      },
      {
        id: 'mvp-backlog',
        title: 'Ý tưởng (chưa có thẻ)',
        cards: [],
      },
    ],
  },
  {
    id: 'board-long',
    name: 'Kế hoạch phát triển sản phẩm FlowBoard giai đoạn một',
    workspaceId: 'ws-default-1',
    role: 'Admin',
    description: 'Kế hoạch chi tiết dành cho toàn bộ đội ngũ kỹ thuật và thiết kế',
    createdAt: '2026-10-26T09:30:00.000Z',
    lists: [
      {
        id: 'long-l1',
        title: 'Danh sách công việc cần hoàn thành trước khi phát hành',
        cards: [
          {
            id: 'long-c1',
            title:
              'Rà soát toàn bộ luồng đăng nhập, đăng xuất và xử lý phiên làm việc hết hạn',
          },
          {
            id: 'long-c2',
            title: 'Kiểm tra việc xuống dòng trong thẻ công việc',
          },
          { id: 'long-c3', title: 'Thẻ ngắn' },
        ],
      },
      {
        id: 'long-l2',
        title: 'Cột dài kiểm tra giao diện',
        cards: [{ id: 'long-c4', title: 'Một thẻ trong cột có tên dài' }],
      },
      {
        id: 'long-l3',
        title: 'Cột trống',
        cards: [],
      },
    ],
  },
  {
    id: 'board-sprint2',
    name: 'Kế hoạch Sprint 2',
    workspaceId: 'ws-default-2',
    role: 'Member',
    description: 'Kế hoạch chuẩn bị cho Sprint tiếp theo',
    createdAt: '2026-10-27T10:00:00.000Z',
    lists: [
      {
        id: 'sp2-l1',
        title: 'Backlog',
        cards: [
          { id: 'sp2-c1', title: 'Kết nối API Board' },
          { id: 'sp2-c2', title: 'Thêm kéo thả thẻ' },
        ],
      },
      { id: 'sp2-l2', title: 'Đang làm', cards: [] },
    ],
  },
  {
    id: 'board-empty',
    name: 'Ý tưởng chưa phân loại',
    workspaceId: 'ws-default-2',
    role: 'Member',
    description: 'Nơi tập hợp các ý tưởng mới phát sinh',
    createdAt: '2026-10-27T11:00:00.000Z',
    lists: [],
  },

  /* Mock Observer Board */
  {
    id: 'board-observer-preview',
    name: 'Dự án FlowBoard (Chỉ xem)',
    workspaceId: 'ws-default-1',
    role: 'Observer',
    description: 'Bảng mẫu với vai trò Observer phục vụ kiểm thử giao diện phân quyền',
    createdAt: '2026-10-28T08:00:00.000Z',
    lists: [
      {
        id: 'obs-l1',
        title: 'Tài liệu tham khảo',
        cards: [
          { id: 'obs-c1', title: 'Hướng dẫn sử dụng hệ thống' },
          { id: 'obs-c2', title: 'Quy trình kiểm thử chất lượng' },
        ],
      },
    ],
  },
]

