export const BOARD_NAME_MAX_LENGTH = 100
export const LIST_NAME_MAX_LENGTH = 50
export const CARD_TITLE_MAX_LENGTH = 255
export const MAX_LISTS_PER_BOARD = 50
export const MAX_CARDS_PER_LIST = 500

export const BOARD_ERROR_MESSAGES = {
  DUPLICATE_NAME: 'Tên bảng đã tồn tại trong Workspace này',
  EMPTY_NAME: 'Tên bảng không được để trống hoặc chỉ chứa khoảng trắng',
  NAME_TOO_LONG: (max: number = BOARD_NAME_MAX_LENGTH) =>
    `Tên bảng quá dài, tối đa ${max} ký tự`,
  API_NOT_AVAILABLE: 'API Board chưa được triển khai. Hãy bật chế độ mock để kiểm tra giao diện Board.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  SYSTEM_ERROR: 'Đã xảy ra lỗi trong quá trình tạo bảng. Vui lòng thử lại sau.',
} as const

