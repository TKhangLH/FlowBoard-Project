import { Briefcase, Shield, Users, ArrowRight } from 'lucide-react'
import type { Workspace } from '../types/workspace.types'

export interface WorkspaceCardProps {
  workspace: Workspace
  onSelect?: (workspace: Workspace) => void
}

export function WorkspaceCard({ workspace, onSelect }: WorkspaceCardProps) {
  const isAdmin = workspace.role === 'Admin'

  return (
    <div
      onClick={() => onSelect?.(workspace)}
      className="group relative flex flex-col justify-between rounded-xl border border-gray-800 bg-gray-900/60 p-5 backdrop-blur-sm transition-all duration-200 hover:-translate-y-1 hover:border-indigo-500/50 hover:bg-gray-900/90 hover:shadow-xl hover:shadow-indigo-500/10 cursor-pointer"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400 group-hover:bg-indigo-500/20 transition-colors">
            <Briefcase className="h-5 w-5" aria-hidden="true" />
          </div>

          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
              isAdmin
                ? 'border border-indigo-500/30 bg-indigo-500/10 text-indigo-300'
                : 'border border-gray-700 bg-gray-800 text-gray-300'
            }`}
          >
            {isAdmin ? (
              <Shield className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Users className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{isAdmin ? 'Admin' : 'Thành viên'}</span>
          </span>
        </div>

        <h3 className="mt-4 text-base font-semibold text-gray-100 group-hover:text-indigo-300 transition-colors line-clamp-1">
          {workspace.name}
        </h3>

        <p className="mt-1.5 text-sm text-gray-400 line-clamp-2 min-h-[2.5rem]">
          {workspace.description || 'Không có mô tả.'}
        </p>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-gray-800/80 pt-4 text-xs text-gray-400">
        <span className="flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{workspace.memberCount || 1} thành viên</span>
        </span>

        <span className="inline-flex items-center gap-1 font-medium text-indigo-400 group-hover:translate-x-0.5 transition-transform">
          <span>Xem bảng</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
    </div>
  )
}

export default WorkspaceCard
