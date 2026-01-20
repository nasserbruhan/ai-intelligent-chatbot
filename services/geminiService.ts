import { GoogleGenAI, Type, Modality, GenerateContentResponse } from "@google/genai";
import { ChatMode, ProcessedResponse, Message, MemoryEntry, MediaAttachment, GroundingSource } from "../types";
import { SYSTEM_INSTRUCTION } from "../constants";

export class GeminiService {
  private getAi() {
    return new GoogleGenAI({ apiKey: process.env.API_KEY || '' });
  }

  async processMessage(
    userMessage: string,
    history: Message[],
    memory: MemoryEntry[],
    selectedMode: ChatMode,
    attachments: MediaAttachment[] = [],
    config: { useThinking?: boolean; useSearch?: boolean; useMaps?: boolean; useFlashLite?: boolean } = {}
  ): Promise<ProcessedResponse> {
    const ai = this.getAi();
    const memoryString = memory.map(m => `${m.key}: ${m.value}`).join('\n');
    const historyString = history.slice(-5).map(h => `${h.role}: ${h.content}`).join('\n');

    const prompt = `
Context Memory:
${memoryString}

Conversation History (recent):
${historyString}

Selected Mode: ${selectedMode}
User Message: ${userMessage}

Please analyze the intent and respond following the strict format.
`;

    // Select model based on complexity and speed requirements
    let modelName = 'gemini-3-flash-preview';
    if (config.useThinking) {
      modelName = 'gemini-3-pro-preview';
    } else if (config.useFlashLite) {
      modelName = 'gemini-2.5-flash-lite-latest';
    } else if (attachments.length > 0) {
      // Use Pro for better multi-modal analysis if requested or complex
      modelName = 'gemini-3-pro-preview';
    }

    const parts: any[] = [{ text: prompt }];
    for (const attachment of attachments) {
      parts.push({
        inlineData: {
          data: attachment.data.split(',')[1],
          mimeType: attachment.mimeType
        }
      });
    }

    const tools: any[] = [];
    if (config.useSearch) tools.push({ googleSearch: {} });
    if (config.useMaps) tools.push({ googleMaps: {} });

    const genConfig: any = {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0.7,
      tools: tools.length > 0 ? tools : undefined,
    };

    if (config.useThinking && modelName === 'gemini-3-pro-preview') {
      genConfig.thinkingConfig = { thinkingBudget: 32768 };
      // maxOutputTokens is not set to allow full response budget
    }

    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: { parts },
        config: genConfig,
      });

      const text = response.text || '';
      const groundingSources: GroundingSource[] = [];
      
      const groundingMetadata = response.candidates?.[0]?.groundingMetadata;
      if (groundingMetadata?.groundingChunks) {
        groundingMetadata.groundingChunks.forEach((chunk: any) => {
          if (chunk.web) groundingSources.push({ title: chunk.web.title, uri: chunk.web.uri });
          if (chunk.maps) groundingSources.push({ title: chunk.maps.title, uri: chunk.maps.uri });
        });
      }

      const parsed = this.parseResponse(text);
      return { ...parsed, groundingSources };
    } catch (error) {
      console.error('Gemini API Error:', error);
      throw error;
    }
  }

  private parseResponse(text: string): ProcessedResponse {
    const modeMatch = text.match(/Mode:\s*(.*)/i);
    const responseMatch = text.match(/Response:\s*([\s\S]*?)(?=Actionable Notes:)/i);
    const notesMatch = text.match(/Actionable Notes:\s*([\s\S]*?)(?=Memory Update:)/i);
    const memoryMatch = text.match(/Memory Update:\s*([\s\S]*)/i);

    return {
      mode: (modeMatch?.[1].trim() as ChatMode) || ChatMode.AUTO_DETECT,
      response: responseMatch?.[1].trim() || text,
      actionableNotes: notesMatch?.[1].trim() || 'No actionable notes.',
      memoryUpdate: memoryMatch?.[1].trim() || 'No memory update.'
    };
  }

  async generateImage(prompt: string, config: { aspectRatio: string; imageSize: string }) {
    const ai = this.getAi();
    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-image-preview',
      contents: { parts: [{ text: prompt }] },
      config: {
        imageConfig: {
          aspectRatio: config.aspectRatio as any,
          imageSize: config.imageSize as any
        }
      }
    });

    const imagePart = response.candidates?.[0]?.content?.parts.find(p => p.inlineData);
    if (imagePart?.inlineData) {
      return `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`;
    }
    throw new Error("No image generated");
  }

  async editImage(base64Image: string, mimeType: string, prompt: string) {
    const ai = this.getAi();
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          { inlineData: { data: base64Image.split(',')[1], mimeType } },
          { text: prompt }
        ]
      }
    });

    const imagePart = response.candidates?.[0]?.content?.parts.find(p => p.inlineData);
    if (imagePart?.inlineData) {
      return `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`;
    }
    throw new Error("No image generated");
  }

  async generateVideo(prompt: string, config: { aspectRatio: '16:9' | '9:16'; resolution: '720p' | '1080p' }, image?: { data: string; mimeType: string }) {
    const ai = this.getAi();
    const payload: any = {
      model: 'veo-3.1-fast-generate-preview',
      prompt,
      config: {
        numberOfVideos: 1,
        resolution: config.resolution,
        aspectRatio: config.aspectRatio
      }
    };

    if (image) {
      payload.image = { imageBytes: image.data.split(',')[1], mimeType: image.mimeType };
    }

    let operation = await ai.models.generateVideos(payload);
    while (!operation.done) {
      await new Promise(resolve => setTimeout(resolve, 10000));
      operation = await ai.operations.getVideosOperation({ operation: operation });
    }

    const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
    const response = await fetch(`${downloadLink}&key=${process.env.API_KEY}`);
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  }

  async transcribe(audioBase64: string) {
    const ai = this.getAi();
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: {
        parts: [
          { inlineData: { data: audioBase64.split(',')[1], mimeType: 'audio/wav' } },
          { text: "Transcribe this audio accurately. Only return the text content." }
        ]
      }
    });
    return response.text;
  }

  async tts(text: string) {
    const ai = this.getAi();
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) throw new Error("TTS failed");
    return base64Audio;
  }
}

export const decodeBase64 = (base64: string) => {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
};

export const encodeBase64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

export async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);
  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}
