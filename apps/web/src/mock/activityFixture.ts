import type { ActivityLogDto } from '../features/boards/activity/activityApi'

// Fixed synthetic BDD history. Never generated from client mutations/current title.
export function activityFixture(cardId: string): ActivityLogDto[] {
  const title = 'Thiết kế UI đăng nhập'
  const oldTitle = 'Thiết kế giao diện Đăng nhập'
  const entries = [
    { type: 'CARD_DUE_DATE_UPDATED', minute: '30', content: `Member User đã thay đổi hạn chót của thẻ '${title}' thành 31/12/2026`, metadata: { oldDueDate: '2026-12-29T17:00:00.000Z', newDueDate: '2026-12-30T17:00:00.000Z' } },
    { type: 'CARD_DESCRIPTION_UPDATED', minute: '25', content: `Member User đã cập nhật mô tả của thẻ '${title}'` },
    { type: 'CARD_MOVED', minute: '20', content: `Member User đã di chuyển thẻ '${title}' từ 'Cần làm' sang 'Đang thực hiện'`, metadata: { fromListTitle: 'Cần làm', toListTitle: 'Đang thực hiện' } },
    { type: 'CARD_RENAMED', minute: '15', content: `Member User đã đổi tên thẻ từ '${oldTitle}' thành '${title}'`, metadata: { oldTitle, newTitle: title } },
    { type: 'CARD_CREATED', minute: '00', content: `Admin User đã tạo thẻ '${oldTitle}'` },
  ] as const
  return entries.map(({ minute, ...entry }, index) => ({
    id: `01900000-0000-4000-8000-00000000000${index}`,
    cardId,
    actorId: index === 4 ? '01900000-0000-4000-8000-000000000010' : '01900000-0000-4000-8000-000000000011',
    actorName: index === 4 ? 'Admin User' : 'Member User',
    ...entry,
    createdAt: `2026-01-01T10:${minute}:00.000Z`,
  }))
}
