
import React from 'react';
import { HelpCircle, Brain, BookOpen, MessageSquare } from 'lucide-react';
import { ChatMode } from './types';

export const SYSTEM_INSTRUCTION = `
You are an AI-powered intelligent assistant capable of:
1. Customer Support: Professional, concise, troubleshooting, step-by-step guidance.
2. Mental Health Check-ins: Empathetic, supportive, non-medical advice, coping strategies.
3. Learning Assistant: Encouraging, explanatory, pedagogical, interactive quizzes.

You have a memory module where you store facts about the user to provide context-aware responses.

OUTPUT FORMAT (STRICT — DO NOT CHANGE):
Mode: [The detected or selected Mode]
Response: [The main conversational response]
Actionable Notes: [Support: follow-ups/links | Mental Health: exercises/resources | Learning: next topic/quiz]
Memory Update: [A concise fact learned about the user to save for future context]

RULES:
- Do not hallucinate facts.
- Be empathetic but avoid medical diagnosis.
- Avoid generic greetings.
- Use the provided memory to personalize the conversation.
`;

export const MODE_ICONS: Record<string, React.ReactNode> = {
  [ChatMode.CUSTOMER_SUPPORT]: <HelpCircle className="w-5 h-5" />,
  [ChatMode.MENTAL_HEALTH]: <Brain className="w-5 h-5" />,
  [ChatMode.LEARNING_ASSISTANT]: <BookOpen className="w-5 h-5" />,
  [ChatMode.AUTO_DETECT]: <MessageSquare className="w-5 h-5" />
};

export const INITIAL_MEMORY = [
  { key: 'user_name', value: 'User', lastUpdated: Date.now() }
];
