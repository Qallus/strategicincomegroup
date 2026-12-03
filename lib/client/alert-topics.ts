export const ALERT_TOPICS = [
  { id: "message", label: "Direct messages", about: "When your SIG team writes to you." },
  { id: "document", label: "Files", about: "When SIG shares a file with you." },
  { id: "task", label: "To-dos", about: "When SIG needs something from you." },
  { id: "profile", label: "Profile changes", about: "When SIG answers a change you asked for." },
] as const;
export type AlertTopic = (typeof ALERT_TOPICS)[number]["id"];
export type AlertChannel = "bell" | "email" | "push" | "sms";
export type ChoiceTopic = AlertTopic | "greetings";

export type AlertSettings = {
  /** False until the settings table exists. */
  ready: boolean;
  email: boolean;
  /** Only the choices the client made, as "channel:topic". */
  choices: Record<string, boolean>;
  texts: { phone: string | null; on: boolean; stopped: boolean; alerts: boolean };
};
/** Everything is on unless turned off, except text alerts, which a client must turn on. */
export const choiceOn = (choices: Record<string, boolean>, channel: AlertChannel, topic: ChoiceTopic) => choices[`${channel}:${topic}`] ?? (channel !== "sms" || topic === "greetings");
const CHANNELS: string[] = ["bell", "email", "push", "sms"];
const TOPICS: string[] = [...ALERT_TOPICS.map((t) => t.id), "greetings"];
export const isChoice = (channel: unknown, topic: unknown): boolean => CHANNELS.includes(channel as string) && TOPICS.includes(topic as string) && (topic !== "greetings" || channel === "email" || channel === "sms");
