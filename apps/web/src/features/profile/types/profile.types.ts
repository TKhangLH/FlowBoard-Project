export interface UserProfile {
  id: string
  email: string
  fullName: string
  name: string
  avatarUrl: string | null
  isEmailVerified: boolean
  createdAt?: string
  updatedAt?: string
}

export interface UpdateNamePayload {
  fullName: string
}

export interface ChangePasswordPayload {
  oldPassword: string
  newPassword: string
  confirmPassword: string
}

export interface ChangePasswordResponse {
  data: {
    accessToken: string
  }
}

export interface EmailNotificationSettings {
  cardAssigned: boolean
  cardComment: boolean
  commentMention: boolean
  updatedAt: string | null
}

export interface UpdateEmailNotificationSettingsInput {
  cardAssigned?: boolean
  cardComment?: boolean
  commentMention?: boolean
}

