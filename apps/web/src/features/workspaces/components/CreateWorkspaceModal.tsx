import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { X, Plus, LoaderCircle, CircleAlert, Briefcase } from 'lucide-react'
import { createWorkspaceSchema } from '../schemas/workspaceSchema'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import type { Workspace } from '../types/workspace.types'

export interface CreateWorkspaceModalProps {
  isOpen: boolean
  onClose: () => void
  onCreated?: (workspace: Workspace) => void
}

export function CreateWorkspaceModal({ isOpen, onClose, onCreated }: CreateWorkspaceModalProps) {
  const createWorkspace = useWorkspaceStore((state) => state.createWorkspace)
  const isLoading = useWorkspaceStore((state) => state.isLoading)
  const storeErrorMessage = useWorkspaceStore((state) => state.errorMessage)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; description?: string }>({})
  const [generalError, setGeneralError] = useState<string | null>(null)

  const baseId = useId()
  const nameId = `${baseId}-name`
  const nameErrorId = `${baseId}-name-error`
  const descriptionId = `${baseId}-description`

  if (!isOpen) return null

  const handleClose = () => {
    if (isLoading) return
    setName('')
    setDescription('')
    setFieldErrors({})
    setGeneralError(null)
    onClose()
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFieldErrors({})
    setGeneralError(null)

    // Validate bằng Zod theo kịch bản BDD (Scenario 2 & 3)
    const result = createWorkspaceSchema.safeParse({ name, description })

    if (!result.success) {
      const formattedErrors = result.error.flatten().fieldErrors
      setFieldErrors({
        name: formattedErrors.name?.[0],
        description: formattedErrors.description?.[0],
      })
      return
    }

    const created = await createWorkspace({
      name: result.data.name,
      description: result.data.description,
    })

    if (created) {
      setName('')
      setDescription('')
      onCreated?.(created)
      onClose()
    } else {
      setGeneralError(storeErrorMessage ?? 'Không thể tạo Không gian làm việc. Vui lòng thử lại.')
    }
  }

  const inputStyle = {
    backgroundColor: 'var(--clr-surface-input)',
    color: 'var(--clr-text)',
    borderColor: 'var(--clr-border-input)',
  } as const

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${baseId}-title`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-fadeIn"
      style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border p-6 shadow-2xl transition-all"
        style={{
          backgroundColor: 'var(--clr-surface-modal)',
          borderColor: 'var(--clr-border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header modal */}
        <div
          className="flex items-center justify-between pb-4 border-b"
          style={{ borderColor: 'var(--clr-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400">
              <Briefcase className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id={`${baseId}-title`}
                className="text-lg font-semibold"
                style={{ color: 'var(--clr-text)' }}
              >
                Tạo Không gian làm việc mới
              </h2>
              <p className="text-xs" style={{ color: 'var(--clr-text-muted)' }}>
                Gom nhóm các bảng công việc của đội ngũ vào chung một không gian
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isLoading}
            className="rounded-lg p-1.5 transition-colors"
            style={{ color: 'var(--clr-text-muted)' }}
            aria-label="Đóng cửa sổ"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {generalError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2.5 text-sm text-red-300"
          >
            <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{generalError}</span>
          </div>
        )}

        {/* Form nhập liệu */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Tên Workspace */}
          <div>
            <label
              htmlFor={nameId}
              className="block text-sm font-medium mb-1.5"
              style={{ color: 'var(--clr-text-secondary)' }}
            >
              Tên Không gian làm việc <span className="text-red-400">*</span>
            </label>
            <input
              id={nameId}
              type="text"
              autoFocus
              placeholder="Ví dụ: Dự án Agile"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (fieldErrors.name) {
                  setFieldErrors((prev) => ({ ...prev, name: undefined }))
                }
              }}
              disabled={isLoading}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? nameErrorId : undefined}
              className="block w-full rounded-lg border px-3.5 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-indigo-500 placeholder:opacity-60"
              style={{
                ...inputStyle,
                ...(fieldErrors.name ? { borderColor: '#ef4444' } : {}),
              }}
            />
            {fieldErrors.name && (
              <p id={nameErrorId} className="mt-1.5 text-xs text-red-400 flex items-center gap-1">
                <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{fieldErrors.name}</span>
              </p>
            )}
          </div>

          {/* Mô tả */}
          <div>
            <label
              htmlFor={descriptionId}
              className="block text-sm font-medium mb-1.5"
              style={{ color: 'var(--clr-text-secondary)' }}
            >
              Mô tả{' '}
              <span className="text-xs font-normal" style={{ color: 'var(--clr-text-muted)' }}>
                (Tùy chọn)
              </span>
            </label>
            <textarea
              id={descriptionId}
              rows={3}
              placeholder="Ví dụ: Không gian làm việc nhóm FlowBoard"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isLoading}
              className="block w-full rounded-lg border px-3.5 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-indigo-500 hover:border-opacity-80 transition-colors resize-none placeholder:opacity-60"
              style={inputStyle}
            />
          </div>

          {/* Buttons Footer */}
          <div
            className="mt-6 flex items-center justify-end gap-3 pt-3 border-t"
            style={{ borderColor: 'var(--clr-border)' }}
          >
            <button
              type="button"
              onClick={handleClose}
              disabled={isLoading}
              className="rounded-lg border px-4 py-2 text-sm font-medium transition-colors"
              style={{
                borderColor: 'var(--clr-border-input)',
                color: 'var(--clr-text-muted)',
              }}
            >
              Hủy
            </button>

            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-indigo-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isLoading ? (
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isLoading ? 'Đang tạo...' : 'Tạo Workspace'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default CreateWorkspaceModal
