import { apiRequest, getApiBaseUrl, getSessionToken } from './apiClient';
import type {
  SupportAttachment,
  SupportCategory,
  SupportPage,
  SupportReply,
  SupportTicket,
} from '../types/support';

export async function fetchSupportTickets(cursor?: string, forceRefresh = false): Promise<SupportPage<SupportTicket>> {
  const query = new URLSearchParams({ limit: '20' });
  if (cursor) query.set('cursor', cursor);
  return apiRequest<SupportPage<SupportTicket>>(`/api/support/tickets?${query.toString()}`, { forceRefresh });
}

export async function createSupportTicket(input: {
  category: SupportCategory;
  title: string;
  description: string;
  attachments: SupportAttachment[];
}): Promise<SupportTicket> {
  const data = await apiRequest<{ ticket: SupportTicket }>('/api/support/tickets', {
    method: 'POST',
    body: input,
  });
  return data.ticket;
}

export async function fetchSupportTicket(id: string): Promise<SupportTicket> {
  const data = await apiRequest<{ ticket: SupportTicket }>(
    `/api/support/tickets/${encodeURIComponent(id)}`,
  );
  return data.ticket;
}

export async function fetchSupportReplies(
  ticketId: string,
  cursor?: string,
): Promise<SupportPage<SupportReply>> {
  const query = new URLSearchParams({ limit: '30' });
  if (cursor) query.set('cursor', cursor);
  return apiRequest<SupportPage<SupportReply>>(
    `/api/support/tickets/${encodeURIComponent(ticketId)}/replies?${query.toString()}`,
  );
}

export async function sendSupportReply(ticketId: string, body: string): Promise<{
  reply: SupportReply;
  ticket: SupportTicket;
}> {
  return apiRequest<{ reply: SupportReply; ticket: SupportTicket }>(
    `/api/support/tickets/${encodeURIComponent(ticketId)}/replies`,
    {
      method: 'POST',
      body: { body },
    },
  );
}

export async function uploadSupportAttachment(file: {
  uri: string;
  name: string;
  type: string;
}): Promise<SupportAttachment> {
  const token = getSessionToken();
  if (!token) throw new Error('Please sign in to continue.');

  return new Promise<SupportAttachment>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${getApiBaseUrl()}/api/support/uploads`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 90_000;

    xhr.onload = () => {
      let payload: {
        ok?: boolean;
        data?: { attachment?: SupportAttachment };
        error?: { message?: string };
      } | null = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload?.ok && payload.data?.attachment) {
        resolve(payload.data.attachment);
        return;
      }
      reject(new Error(payload?.error?.message ?? 'Attachment upload failed'));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading attachment'));
    xhr.ontimeout = () => reject(new Error('Attachment upload timed out'));

    const form = new FormData();
    form.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as unknown as Blob);
    xhr.send(form);
  });
}
