import type { InAppNotificationDto } from '../notifications/contracts.js';

export interface PushInstallationsRepository {
  save(userId: string, fid: string): Promise<void>;
  removeForUser(userId: string, fid: string): Promise<void>;
  listForUser(userId: string): Promise<string[]>;
  remove(fid: string): Promise<void>;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

export interface PushDeliveryFailure {
  fid: string;
  code: string;
}

export interface FirebasePushSender {
  send(fids: string[], payload: PushPayload): Promise<PushDeliveryFailure[]>;
}

export interface PushNotificationService {
  readonly deliveryConfigured: boolean;
  registerInstallation(userId: string, fid: string): Promise<void>;
  removeInstallation(userId: string, fid: string): Promise<void>;
  notify(notification: InAppNotificationDto): Promise<void>;
}
