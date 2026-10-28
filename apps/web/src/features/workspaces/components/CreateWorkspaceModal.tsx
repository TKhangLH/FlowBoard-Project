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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${baseId}-title`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fadeIn"
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-gray-800 bg-gray-900 p-6 shadow-2xl transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header modal */}
        <div className="flex items-center justify-between pb-4 border-b border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400">
              <Briefcase className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id={`${baseId}-title`} className="text-lg font-semibold text-gray-100">
                Tạo Không gian làm việc mới
              </h2>
              <p className="text-xs text-gray-400">
                Gom nhóm các bảng công việc của đội ngũ vào chung một không gian
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isLoading}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-800 hover:text-gray-200 transition-colors"
            aria-label="Đóng cửa sổ"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {generalError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2.5 text-sm text-red-200"
          >
            <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{generalError}</span>
          </div>
        )}

        {/* Form nhập liệu */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Tên Workspace */}
          <div>
            <label htmlFor={nameId} className="block text-sm font-medium text-gray-200 mb-1.5">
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
              className={`block w-full rounded-lg border bg-gray-950 px-3.5 py-2.5 text-sm text-gray-100 placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-indigo-500 transition-colors ${
                fieldErrors.name
                  ? 'border-red-500 focus-visible:outline-red-500'
                  : 'border-gray-800 hover:border-gray-700'
              }`}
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
            <label htmlFor={descriptionId} className="block text-sm font-medium text-gray-200 mb-1.5">
              Mô tả <span className="text-xs text-gray-500 font-normal">(Tùy chọn)</span>
            </label>
            <textarea
              id={descriptionId}
              rows={3}
              placeholder="Ví dụ: Không gian làm việc nhóm FlowBoard"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isLoading}
              className="block w-full rounded-lg border border-gray-800 bg-gray-950 px-3.5 py-2.5 text-sm text-gray-100 placeholder:text-gray-500 focus-visible:outline-2 focus-visible:outline-indigo-500 hover:border-gray-700 transition-colors resize-none"
            />
          </div>

          {/* Buttons Footer */}
          <div className="mt-6 flex items-center justify-end gap-3 pt-3 border-t border-gray-800">
            <button
              type="button"
              onClick={handleClose}
              disabled={isLoading}
              className="rounded-lg border border-gray-700 px-4 py-2 text-sm font-medium text-gray-300 hover:bg-gray-800 hover:text-white transition-colors"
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
