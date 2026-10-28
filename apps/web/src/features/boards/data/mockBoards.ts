import type { Board } from '../types/board.types'

export const MOCK_BOARDS: Board[] = [
  {
    id: 'board-mvp',
    name: 'FlowBoard MVP',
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
    name: 'Kế hoạch phát triển sản phẩm FlowBoard giai đoạn một dành cho toàn bộ đội ngũ kỹ thuật và thiết kế',
    lists: [
      {
        id: 'long-l1',
        title: 'Danh sách công việc cần hoàn thành trước khi phát hành bản thử nghiệm nội bộ',
        cards: [
          {
            id: 'long-c1',
            title:
              'Rà soát toàn bộ luồng đăng nhập, đăng xuất và xử lý phiên làm việc hết hạn trên nhiều trình duyệt khác nhau',
          },
          {
            id: 'long-c2',
            title: 'Chuoi_ky_tu_rat_dai_khong_co_khoang_trang_de_kiem_tra_viec_xuong_dong_trong_the_cong_viec',
          },
          { id: 'long-c3', title: 'Thẻ ngắn' },
        ],
      },
      {
        id: 'long-l2',
        title: 'Cột_không_có_khoảng_trắng_với_tên_rất_dài_để_kiểm_tra_xuống_dòng',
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
    lists: [],
  },
]
