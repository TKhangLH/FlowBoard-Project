import { Modal } from '../../../shared/components/Modal'
import { formatDueDate } from '../due-date/dueDate'

export interface RescheduleConfirmModalProps {
  cardTitle: string
  targetDateIso: string
  onConfirm: () => void
  onCancel: () => void
}

export function RescheduleConfirmModal({
  cardTitle,
  targetDateIso,
  onConfirm,
  onCancel,
}: RescheduleConfirmModalProps) {
  return (
    <Modal title="Xác nhận thay đổi hạn chót" onClose={onCancel}>
      <div className="space-y-4">
        <div
          role="alert"
          className="p-3 rounded border border-amber-500/30 bg-amber-500/10 text-amber-300 text-sm"
        >
          <strong>Lưu ý:</strong> Hạn chót mới (
          <strong>{formatDueDate(targetDateIso) ?? targetDateIso}</strong>) nằm trong{' '}
          <strong>quá khứ</strong>. Thẻ này sẽ được đánh dấu là <em>Quá hạn (Overdue)</em>.
        </div>

        <p className="text-sm text-[var(--clr-text-secondary)]">
          Bạn có chắc chắn muốn chuyển thẻ <strong>"{cardTitle}"</strong> về ngày này không?
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            className="label-button"
            onClick={onCancel}
            autoFocus
          >
            Hủy thao tác
          </button>
          <button
            type="button"
            className="label-button bg-amber-600 hover:bg-amber-500 text-white font-medium"
            onClick={onConfirm}
          >
            Xác nhận đổi ngày
          </button>
        </div>
      </div>
    </Modal>
  )
}
