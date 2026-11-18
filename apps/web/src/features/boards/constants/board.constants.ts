export const BOARD_NAME_MAX_LENGTH = 100
export const LIST_NAME_MAX_LENGTH = 50
export const CARD_TITLE_MAX_LENGTH = 255
export const CARD_DESCRIPTION_MAX_LENGTH = 10_000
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

export const LIST_ERROR_MESSAGES = {
  DUPLICATE_NAME: 'Tên danh sách đã tồn tại trong bảng này',
  MAX_REACHED: 'Bảng đã đạt số lượng danh sách tối đa',
  EMPTY_NAME: 'Tên danh sách không được để trống hoặc chỉ chứa khoảng trắng',
  RENAME_EMPTY: 'Tên cột không được để trống hoặc chỉ chứa khoảng trắng',
  NAME_TOO_LONG: (max: number = LIST_NAME_MAX_LENGTH) =>
    `Tên danh sách quá dài, tối đa ${max} ký tự`,
  RENAME_SYSTEM_ERROR: 'Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.',
  DELETE_CONFIRMATION: 'Danh sách đang có thẻ. Máy chủ có thể từ chối xóa nếu chưa hỗ trợ xóa danh sách có thẻ; khi đó dữ liệu sẽ được giữ nguyên.',
} as const

export const CARD_ERROR_MESSAGES = {
  EMPTY_TITLE: 'Tiêu đề thẻ không được để trống',
  WHITESPACE_ONLY_TITLE: 'Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng',
  MAX_REACHED: 'Danh sách đã đạt số lượng thẻ tối đa',
  TITLE_TOO_LONG: (max: number = CARD_TITLE_MAX_LENGTH) =>
    `Tiêu đề thẻ quá dài, tối đa ${max} ký tự`,
  SYSTEM_ERROR: 'Đã xảy ra lỗi trong quá trình tạo thẻ. Vui lòng thử lại sau.',
  RENAME_SYSTEM_ERROR: 'Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.',
  API_NOT_AVAILABLE: 'API tạo thẻ chưa được tích hợp.',
} as const
