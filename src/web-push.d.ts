/** The parts of web-push that Connect uses. Version 4 comes without types. */
declare module 'web-push' {
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function generateRequestDetails(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: {
      TTL: number;
      urgency: 'very-low' | 'low' | 'normal' | 'high';
      topic: string;
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
    },
  ): { headers: Record<string, string | number>; body: Buffer };
}
