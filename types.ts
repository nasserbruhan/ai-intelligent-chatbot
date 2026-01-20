
export enum ChatMode {
  CUSTOMER_SUPPORT = 'Customer Support',
  MENTAL_HEALTH = 'Mental Health',
  LEARNING_ASSISTANT = 'Learning Assistant',
  AUTO_DETECT = 'Auto Detect'
}

export interface MediaAttachment {
  data: string;
  mimeType: string;
  url: string;
}

export interface GroundingSource {
  title?: string;
  uri?: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  mode?: ChatMode;
  notes?: string;
  attachments?: MediaAttachment[];
  groundingSources?: GroundingSource[];
  thinking?: boolean;
}

export interface MemoryEntry {
  key: string;
  value: string;
  lastUpdated: number;
}

export interface ProcessedResponse {
  mode: ChatMode;
  response: string;
  actionableNotes: string;
  memoryUpdate: string;
  groundingSources?: GroundingSource[];
}

export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  memory: MemoryEntry[];
  lastActive: number;
  currentMode: ChatMode;
}
