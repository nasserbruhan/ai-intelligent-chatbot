import React, { useState, useEffect, useRef } from 'react';
import { 
  Plus, Settings, Trash2, Send, Database, Loader2, Info, 
  Mic, Image as ImageIcon, Video, Search, MapPin, 
  BrainCircuit, Sparkles, Volume2, Maximize, X, Globe, Phone, FileVideo, 
  Zap, Sliders, Layers, Copy, Check, Share
} from 'lucide-react';
import { GoogleGenAI, Modality } from '@google/genai';
import { ChatMode, Message, ChatSession, MemoryEntry, MediaAttachment } from './types';
import { GeminiService, decodeBase64, encodeBase64, decodeAudioData } from './services/geminiService';
import { MODE_ICONS, INITIAL_MEMORY } from './constants';

const gemini = new GeminiService();

const App: React.FC = () => {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [selectedMode, setSelectedMode] = useState<ChatMode>(ChatMode.AUTO_DETECT);
  const [isThinking, setIsThinking] = useState(false);
  const [useSearch, setUseSearch] = useState(false);
  const [useMaps, setUseMaps] = useState(false);
  const [useFlashLite, setUseFlashLite] = useState(false);
  const [isLiveActive, setIsLiveActive] = useState(false);
  const [attachments, setAttachments] = useState<MediaAttachment[]>([]);
  const [videoGenProgress, setVideoGenProgress] = useState<string | null>(null);
  const [imageSettings, setImageSettings] = useState({ aspectRatio: '1:1', imageSize: '1K' });
  const [showSettings, setShowSettings] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const currentSession = sessions.find(s => s.id === currentSessionId);

  // Live API refs
  const liveSessionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('ai_chatbot_sessions');
    if (saved) {
      const parsed = JSON.parse(saved);
      setSessions(parsed);
      if (parsed.length > 0) setCurrentSessionId(parsed[0].id);
    } else {
      createNewSession();
    }
  }, []);

  useEffect(() => {
    if (sessions.length > 0) {
      localStorage.setItem('ai_chatbot_sessions', JSON.stringify(sessions));
    }
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [sessions]);

  const checkApiKey = async () => {
    // @ts-ignore
    if (window.aistudio && !(await window.aistudio.hasSelectedApiKey())) {
      // @ts-ignore
      await window.aistudio.openSelectKey();
    }
  };

  const createNewSession = () => {
    const newSession: ChatSession = {
      id: Date.now().toString(),
      title: 'New Conversation',
      messages: [],
      memory: [...INITIAL_MEMORY],
      lastActive: Date.now(),
      currentMode: ChatMode.AUTO_DETECT
    };
    setSessions(prev => [newSession, ...prev]);
    setCurrentSessionId(newSession.id);
  };

  const deleteSession = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const filtered = sessions.filter(s => s.id !== id);
    setSessions(filtered);
    if (currentSessionId === id) {
      setCurrentSessionId(filtered.length > 0 ? filtered[0].id : null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    for (const file of Array.from(files)) {
      const reader = new FileReader();
      reader.onload = () => {
        setAttachments(prev => [...prev, {
          data: reader.result as string,
          mimeType: file.type,
          url: URL.createObjectURL(file)
        }]);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() && attachments.length === 0) return;
    if (!currentSessionId || isLoading) return;

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: input,
      timestamp: Date.now(),
      attachments: [...attachments],
      thinking: isThinking
    };

    setSessions(prev => prev.map(s => 
      s.id === currentSessionId 
        ? { ...s, messages: [...s.messages, userMsg], lastActive: Date.now() } 
        : s
    ));
    setInput('');
    setAttachments([]);
    setIsLoading(true);

    try {
      const lowerInput = userMsg.content.toLowerCase();
      
      if (lowerInput.startsWith('/gen')) {
        await checkApiKey();
        const prompt = userMsg.content.replace('/gen', '').trim();
        const imageUrl = await gemini.generateImage(prompt, imageSettings);
        addAssistantMessage({
          id: Date.now().toString(),
          role: 'assistant',
          content: `Generated image: "${prompt}"`,
          timestamp: Date.now(),
          attachments: [{ data: imageUrl, mimeType: 'image/png', url: imageUrl }]
        });
      } else if (lowerInput.startsWith('/edit') && userMsg.attachments?.length) {
        const prompt = userMsg.content.replace('/edit', '').trim();
        const firstImg = userMsg.attachments[0];
        const editedUrl = await gemini.editImage(firstImg.data, firstImg.mimeType, prompt);
        addAssistantMessage({
          id: Date.now().toString(),
          role: 'assistant',
          content: `Edited image: "${prompt}"`,
          timestamp: Date.now(),
          attachments: [{ data: editedUrl, mimeType: 'image/png', url: editedUrl }]
        });
      } else if (lowerInput.startsWith('/video')) {
        await checkApiKey();
        setVideoGenProgress("Preparing your video masterpiece... (this can take 2-3 minutes)");
        const prompt = userMsg.content.replace('/video', '').trim();
        const firstImg = userMsg.attachments?.[0];
        const videoUrl = await gemini.generateVideo(prompt, { aspectRatio: '16:9', resolution: '720p' }, firstImg);
        addAssistantMessage({
          id: Date.now().toString(),
          role: 'assistant',
          content: `Generated video: "${prompt}"`,
          timestamp: Date.now(),
          attachments: [{ data: videoUrl, mimeType: 'video/mp4', url: videoUrl }]
        });
      } else {
        const session = sessions.find(s => s.id === currentSessionId)!;
        const result = await gemini.processMessage(
          userMsg.content,
          session.messages,
          session.memory,
          selectedMode,
          userMsg.attachments,
          { useThinking: isThinking, useSearch, useMaps, useFlashLite }
        );

        addAssistantMessage({
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: result.response,
          timestamp: Date.now(),
          mode: result.mode,
          notes: result.actionableNotes,
          groundingSources: result.groundingSources
        }, result.memoryUpdate);
      }
    } catch (error) {
      console.error(error);
      addAssistantMessage({
        id: Date.now().toString(),
        role: 'assistant',
        content: `Error: ${error instanceof Error ? error.message : 'System failure.'}`,
        timestamp: Date.now()
      });
    } finally {
      setIsLoading(false);
      setVideoGenProgress(null);
    }
  };

  const addAssistantMessage = (msg: Message, memoryUpdate?: string) => {
    setSessions(prev => prev.map(s => {
      if (s.id === currentSessionId) {
        const updatedMemory = memoryUpdate && memoryUpdate.toLowerCase() !== 'no memory update.' 
          ? [...s.memory, { key: `signal_${Date.now()}`, value: memoryUpdate, lastUpdated: Date.now() }].slice(-10) 
          : s.memory;

        return {
          ...s,
          messages: [...s.messages, msg],
          memory: updatedMemory,
          title: s.messages.length <= 1 ? (msg.content.length > 30 ? msg.content.slice(0, 30) + '...' : msg.content) : s.title,
          currentMode: msg.mode || s.currentMode
        };
      }
      return s;
    }));
  };

  const startVoiceLive = async () => {
    await checkApiKey();
    setIsLiveActive(true);
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });
    
    audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    let nextStartTime = 0;
    const sources = new Set<AudioBufferSourceNode>();

    try {
      liveSessionRef.current = await ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: async () => {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const source = audioContextRef.current!.createMediaStreamSource(stream);
            const processor = audioContextRef.current!.createScriptProcessor(4096, 1, 1);
            
            processor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              const int16 = new Int16Array(inputData.length);
              for (let i = 0; i < inputData.length; i++) int16[i] = inputData[i] * 32768;
              liveSessionRef.current?.sendRealtimeInput({
                media: { data: encodeBase64(new Uint8Array(int16.buffer)), mimeType: 'audio/pcm;rate=16000' }
              });
            };
            
            source.connect(processor);
            processor.connect(audioContextRef.current!.destination);
          },
          onmessage: async (msg) => {
            const audioBase64 = msg.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (audioBase64 && audioContextRef.current) {
              const buffer = await decodeAudioData(decodeBase64(audioBase64), audioContextRef.current, 24000, 1);
              const source = audioContextRef.current.createBufferSource();
              source.buffer = buffer;
              source.connect(audioContextRef.current.destination);
              nextStartTime = Math.max(nextStartTime, audioContextRef.current.currentTime);
              source.start(nextStartTime);
              nextStartTime += buffer.duration;
              sources.add(source);
            }
            if (msg.serverContent?.interrupted) {
              sources.forEach(s => s.stop());
              sources.clear();
            }
          },
          onerror: (e) => console.error("Live API Error:", e),
          onclose: () => setIsLiveActive(false)
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } } }
        }
      });
    } catch (err) {
      console.error(err);
      setIsLiveActive(false);
    }
  };

  const playTTS = async (id: string, text: string) => {
    if (speakingMsgId === id) return;
    setSpeakingMsgId(id);
    try {
      const base64 = await gemini.tts(text);
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const buffer = await decodeAudioData(decodeBase64(base64), audioCtx, 24000, 1);
      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(audioCtx.destination);
      source.onended = () => setSpeakingMsgId(null);
      source.start();
    } catch (e) {
      console.error("TTS Play Error:", e);
      setSpeakingMsgId(null);
    }
  };

  const handleCopy = async (id: string, content: string) => {
    if (copiedMsgId === id) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId(null), 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  };

  const startTranscription = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mediaRecorder.ondataavailable = (e) => chunks.push(e.data);
      mediaRecorder.onstop = async () => {
        const blob = new Blob(chunks, { type: 'audio/wav' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          setIsLoading(true);
          try {
            const transcript = await gemini.transcribe(reader.result as string);
            setInput(transcript || '');
          } catch (err) {
            console.error(err);
          } finally {
            setIsLoading(false);
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorder.start();
      setTimeout(() => mediaRecorder.stop(), 4000);
    } catch (e) {
      console.error("Transcription Error:", e);
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 font-sans">
      {/* Sidebar */}
      <aside className="w-80 border-r border-slate-200 bg-white flex flex-col hidden lg:flex shadow-sm transition-all">
        <div className="p-6 border-b border-slate-100 flex items-center justify-between">
          <h1 className="text-xl font-black text-slate-800 flex items-center gap-2">
            <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-200 transform rotate-3">
              <Sparkles className="text-white w-5 h-5 -rotate-3" />
            </div>
            Gemini Pro
          </h1>
          <button onClick={createNewSession} className="p-2 hover:bg-slate-100 rounded-xl transition-all text-slate-400 hover:text-blue-600">
            <Plus className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2 custom-scrollbar">
          <div className="px-2 pb-2">
            <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-4">Conversations</h3>
            {sessions.map(s => (
              <div
                key={s.id}
                onClick={() => setCurrentSessionId(s.id)}
                className={`p-3 rounded-xl cursor-pointer transition-all flex items-center justify-between group mb-1 ${
                  currentSessionId === s.id ? 'bg-blue-50 text-blue-700 shadow-sm border border-blue-100' : 'hover:bg-slate-50 text-slate-600 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-3 truncate">
                  <span className="truncate text-sm font-semibold">{s.title}</span>
                </div>
                <button onClick={(e) => deleteSession(s.id, e)} className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-500 transition-all">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="px-2 pt-6 border-t border-slate-100">
            <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-4">Intelligence Stack</h3>
            <div className="space-y-1">
              <button 
                onClick={() => setIsThinking(!isThinking)} 
                className={`w-full p-3 rounded-xl text-left text-xs flex items-center gap-3 transition-all ${isThinking ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-100' : 'hover:bg-slate-50 text-slate-600'}`}
              >
                <BrainCircuit className="w-4 h-4" /> Deep Thinking
              </button>
              <button 
                onClick={() => setUseSearch(!useSearch)} 
                className={`w-full p-3 rounded-xl text-left text-xs flex items-center gap-3 transition-all ${useSearch ? 'bg-emerald-50 text-emerald-700 font-bold border border-emerald-100' : 'hover:bg-slate-50 text-slate-600'}`}
              >
                <Globe className="w-4 h-4" /> Search Grounding
              </button>
              <button 
                onClick={() => setUseMaps(!useMaps)} 
                className={`w-full p-3 rounded-xl text-left text-xs flex items-center gap-3 transition-all ${useMaps ? 'bg-rose-50 text-rose-700 font-bold border border-rose-100' : 'hover:bg-slate-50 text-slate-600'}`}
              >
                <MapPin className="w-4 h-4" /> Map Knowledge
              </button>
              <button 
                onClick={() => setUseFlashLite(!useFlashLite)} 
                className={`w-full p-3 rounded-xl text-left text-xs flex items-center gap-3 transition-all ${useFlashLite ? 'bg-amber-50 text-amber-700 font-bold border border-amber-100' : 'hover:bg-slate-50 text-slate-600'}`}
              >
                <Zap className="w-4 h-4" /> Turbo Mode (Lite)
              </button>
            </div>
          </div>
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-100">
          <button 
            onClick={startVoiceLive}
            className="w-full bg-slate-900 text-white py-3.5 px-4 rounded-xl flex items-center justify-center gap-3 hover:bg-black transition-all shadow-xl shadow-slate-200 font-bold text-sm"
          >
            <Phone className="w-4 h-4" /> Start Live Call
          </button>
        </div>
      </aside>

      {/* Main Area */}
      <main className="flex-1 flex flex-col bg-white relative">
        {/* Header */}
        <header className="h-16 px-6 border-b border-slate-100 flex items-center justify-between z-20 bg-white/80 backdrop-blur-md sticky top-0">
          <div className="flex bg-slate-100 p-1.5 rounded-2xl shadow-inner">
            {Object.values(ChatMode).map(mode => (
              <button
                key={mode}
                onClick={() => setSelectedMode(mode)}
                className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all ${selectedMode === mode ? 'bg-white shadow-sm text-blue-600' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {mode}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button onClick={() => setShowSettings(!showSettings)} className={`p-2 rounded-xl transition-all ${showSettings ? 'bg-blue-50 text-blue-600' : 'text-slate-400 hover:bg-slate-50'}`}>
              <Sliders className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Settings Panel */}
        {showSettings && (
          <div className="absolute top-16 right-6 w-80 bg-white border border-slate-200 rounded-2xl shadow-2xl p-6 z-30 animate-in slide-in-from-top-4 duration-200">
            <h4 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center justify-between">
              Image Generation Config <X onClick={() => setShowSettings(false)} className="w-4 h-4 cursor-pointer hover:text-slate-800" />
            </h4>
            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-2">Aspect Ratio</label>
                <div className="grid grid-cols-4 gap-2">
                  {['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9'].map(r => (
                    <button 
                      key={r} 
                      onClick={() => setImageSettings(p => ({ ...p, aspectRatio: r }))}
                      className={`p-2 text-[10px] rounded-lg border transition-all ${imageSettings.aspectRatio === r ? 'bg-blue-600 text-white border-blue-600' : 'border-slate-200 hover:bg-slate-50 text-slate-600'}`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-2">Image Quality (Size)</label>
                <div className="grid grid-cols-3 gap-2">
                  {['1K', '2K', '4K'].map(s => (
                    <button 
                      key={s} 
                      onClick={() => setImageSettings(p => ({ ...p, imageSize: s }))}
                      className={`p-2 text-[10px] rounded-lg border transition-all ${imageSettings.imageSize === s ? 'bg-blue-600 text-white border-blue-600' : 'border-slate-200 hover:bg-slate-50 text-slate-600'}`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Chat Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 lg:px-12 space-y-10 custom-scrollbar bg-slate-50/20">
          {(!currentSession || currentSession.messages.length === 0) ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-8 animate-in fade-in duration-500">
              <div className="relative">
                <div className="w-24 h-24 bg-blue-600 rounded-[2.5rem] flex items-center justify-center rotate-6 shadow-[0_20px_50px_rgba(37,99,235,0.3)]">
                  <Sparkles className="text-white w-12 h-12 -rotate-6" />
                </div>
                <div className="absolute -bottom-2 -right-2 w-10 h-10 bg-indigo-500 rounded-2xl flex items-center justify-center shadow-lg animate-bounce">
                  <BrainCircuit className="text-white w-5 h-5" />
                </div>
              </div>
              <div>
                <h2 className="text-4xl font-black text-slate-900 mb-3 tracking-tight">Applied Multimodal AI</h2>
                <p className="text-slate-500 text-lg leading-relaxed">
                  The ultimate creative companion. High-fidelity image editing, video generation, and grounded intelligence.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4 w-full">
                <div className="p-4 bg-white border border-slate-200 rounded-2xl text-left hover:border-blue-500 hover:shadow-xl transition-all cursor-pointer group" onClick={() => setInput("/gen A majestic futuristic city floating in the sky, cinematic lighting")}>
                  <ImageIcon className="w-6 h-6 text-blue-600 mb-2 group-hover:scale-110 transition-transform" />
                  <div className="text-xs font-black text-slate-800 uppercase tracking-tighter">Generate Art</div>
                  <div className="text-[10px] text-slate-400 mt-1">Use /gen [prompt]</div>
                </div>
                <div className="p-4 bg-white border border-slate-200 rounded-2xl text-left hover:border-indigo-500 hover:shadow-xl transition-all cursor-pointer group" onClick={() => setInput("Can you analyze the recent trends in quantum computing?")}>
                  <Search className="w-6 h-6 text-indigo-600 mb-2 group-hover:scale-110 transition-transform" />
                  <div className="text-xs font-black text-slate-800 uppercase tracking-tighter">Live Research</div>
                  <div className="text-[10px] text-slate-400 mt-1">Grounded web search</div>
                </div>
              </div>
            </div>
          ) : (
            currentSession.messages.map((msg, i) => (
              <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'} animate-in slide-in-from-bottom-2`}>
                <div className={`max-w-[85%] lg:max-w-[70%] group ${msg.role === 'user' ? 'bg-blue-600 text-white rounded-2xl rounded-tr-none shadow-lg shadow-blue-100' : 'bg-white border border-slate-200 rounded-2xl rounded-tl-none shadow-sm'} p-5 relative`}>
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-3 mb-4">
                      {msg.attachments.map((a, idx) => (
                        <div key={idx} className="relative rounded-2xl overflow-hidden border border-slate-200/50 bg-slate-100 shadow-sm group/media">
                          {a.mimeType.startsWith('image') ? (
                            <img src={a.url} alt="Uploaded" className="max-h-80 object-contain rounded-2xl" />
                          ) : (
                            <video src={a.url} controls className="max-h-80 rounded-2xl" />
                          )}
                          <div className="absolute top-2 right-2 opacity-0 group-hover/media:opacity-100 transition-opacity">
                            <button onClick={() => window.open(a.url)} className="p-2 bg-black/50 text-white rounded-full backdrop-blur-md">
                              <Maximize className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[15px] leading-relaxed whitespace-pre-wrap font-medium">{msg.content}</p>
                  
                  {msg.groundingSources && msg.groundingSources.length > 0 && (
                    <div className="mt-5 pt-4 border-t border-slate-100 space-y-3">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] flex items-center gap-2"><Globe className="w-3.5 h-3.5" /> Verified Knowledge</p>
                      <div className="flex flex-wrap gap-2">
                        {msg.groundingSources.map((s, idx) => (
                          <a key={idx} href={s.uri} target="_blank" rel="noopener noreferrer" className="text-[11px] bg-slate-50 text-blue-600 hover:bg-blue-100 border border-slate-100 px-3 py-1.5 rounded-xl flex items-center gap-2 transition-all">
                            {s.title || 'Signal Source'} <Maximize className="w-2.5 h-2.5 opacity-50" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between mt-4 border-t border-slate-50 pt-3">
                    <div className="flex gap-2">
                      {msg.role === 'assistant' && (
                        <button 
                          onClick={() => playTTS(msg.id, msg.content)} 
                          disabled={speakingMsgId === msg.id}
                          className="p-2 hover:bg-slate-50 rounded-xl text-slate-400 hover:text-blue-600 transition-all flex items-center gap-2 text-[10px] font-black uppercase tracking-tighter disabled:opacity-50"
                        >
                          {speakingMsgId === msg.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          {speakingMsgId === msg.id ? 'Speaking...' : 'Speak'}
                        </button>
                      )}
                      <button 
                        onClick={() => handleCopy(msg.id, msg.content)} 
                        className={`p-2 rounded-xl transition-all flex items-center gap-2 text-[10px] font-black uppercase tracking-tighter ${
                          copiedMsgId === msg.id 
                            ? 'bg-emerald-50 text-emerald-600' 
                            : msg.role === 'user' ? 'text-blue-100 hover:text-white hover:bg-white/10' : 'text-slate-400 hover:bg-slate-50 hover:text-blue-600'
                        }`}
                        title="Copy to Clipboard"
                      >
                        {copiedMsgId === msg.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      {msg.role === 'assistant' && msg.mode && <span className="text-[9px] uppercase font-black text-slate-300 tracking-[0.1em]">{msg.mode}</span>}
                      {msg.role === 'assistant' && msg.thinking && <BrainCircuit className="w-3.5 h-3.5 text-indigo-300" />}
                    </div>
                  </div>
                </div>
                {msg.notes && msg.notes !== 'No actionable notes.' && (
                  <div className="mt-3 ml-4 p-4 bg-amber-50/40 border border-amber-100 rounded-2xl text-xs text-amber-800 max-w-[65%] flex gap-3 shadow-sm shadow-amber-50 animate-in fade-in slide-in-from-left-2">
                    <Info className="w-4 h-4 shrink-0 text-amber-500 mt-0.5" />
                    <div className="space-y-1">
                      <span className="font-black text-[10px] uppercase tracking-wider text-amber-600 block">System Suggestion</span>
                      <span className="leading-relaxed font-medium">{msg.notes}</span>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
          {isLoading && (
            <div className="flex flex-col gap-4 animate-in fade-in">
              <div className="flex items-center gap-3 text-slate-400">
                <div className="w-10 h-10 bg-blue-100 rounded-2xl flex items-center justify-center shadow-inner">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-black uppercase tracking-widest text-slate-500">Processing Pipeline</span>
                  <span className="text-[11px] italic font-medium">{videoGenProgress || "Analyzing context & synthesizing response..."}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Long-term Memory Indicator */}
        {currentSession && currentSession.memory.length > 0 && (
          <div className="absolute top-20 right-8 w-64 bg-white/95 backdrop-blur-xl border border-slate-200 rounded-[2rem] shadow-[0_25px_50px_-12px_rgba(0,0,0,0.1)] p-6 hidden 2xl:block z-10 transition-all hover:scale-[1.02] border-blue-50">
            <h4 className="text-[11px] uppercase font-black text-slate-400 mb-4 flex items-center gap-2 tracking-widest">
              <Database className="w-4 h-4 text-blue-500" /> Neural Memory
            </h4>
            <div className="space-y-3">
              {currentSession.memory.map((m, i) => (
                <div key={i} className="text-[11px] bg-slate-50 p-3 rounded-2xl text-slate-600 font-medium italic border border-slate-100 shadow-sm">
                  <span className="text-blue-400 mr-2">●</span> "{m.value}"
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Attachment Preview Bar */}
        <div className="absolute bottom-[90px] left-0 right-0 z-10 pointer-events-none">
          <div className="max-w-4xl mx-auto px-6 pointer-events-auto">
            {attachments.length > 0 && (
              <div className="flex gap-3 overflow-x-auto pb-4 custom-scrollbar">
                {attachments.map((a, i) => (
                  <div key={i} className="relative group shrink-0 animate-in zoom-in duration-200">
                    <img src={a.url} alt="preview" className="w-20 h-20 object-cover rounded-[1.5rem] border-4 border-white shadow-2xl" />
                    <button 
                      onClick={() => setAttachments(prev => prev.filter((_, idx) => idx !== i))}
                      className="absolute -top-2 -right-2 bg-slate-900 text-white rounded-full p-1.5 shadow-xl hover:bg-red-500 transition-all"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Input Control Area */}
        <div className="p-6 lg:px-12 bg-white border-t border-slate-100">
          <div className="max-w-4xl mx-auto">
            <div className="flex items-center gap-2 mb-3">
              <input type="file" multiple hidden ref={fileInputRef} onChange={handleFileUpload} accept="image/*,video/*" />
              <button onClick={() => fileInputRef.current?.click()} className="p-3 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-2xl transition-all" title="Attach Media"><ImageIcon className="w-5.5 h-5.5" /></button>
              <button onClick={startTranscription} className="p-3 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-2xl transition-all" title="Voice Dictation"><Mic className="w-5.5 h-5.5" /></button>
              <button onClick={() => setInput('/gen ')} className="p-3 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-2xl transition-all" title="Generate Image"><Sparkles className="w-5.5 h-5.5" /></button>
              <button onClick={() => setInput('/video ')} className="p-3 text-slate-400 hover:text-purple-600 hover:bg-purple-50 rounded-2xl transition-all" title="Generate Video"><FileVideo className="w-5.5 h-5.5" /></button>
              <div className="w-px h-6 bg-slate-200 mx-2" />
              <div className="flex gap-1">
                {isThinking && <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg"><BrainCircuit className="w-4 h-4" /></div>}
                {useSearch && <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg"><Globe className="w-4 h-4" /></div>}
                {useMaps && <div className="p-1.5 bg-rose-50 text-rose-600 rounded-lg"><MapPin className="w-4 h-4" /></div>}
              </div>
            </div>
            <form onSubmit={handleSendMessage} className="flex gap-4 relative">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="Message Gemini... Use /gen for art, /video for motion, or /edit with images"
                className="flex-1 bg-slate-50 border border-slate-200 rounded-[1.5rem] px-6 py-4 text-sm focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all outline-none resize-none min-h-[60px] max-h-[200px] font-medium"
                rows={1}
                disabled={isLoading}
              />
              <button 
                type="submit" 
                disabled={isLoading || (!input.trim() && attachments.length === 0)}
                className="bg-blue-600 text-white h-[60px] w-[60px] rounded-3xl font-black shadow-[0_10px_25px_rgba(37,99,235,0.4)] hover:bg-blue-700 disabled:opacity-50 transition-all flex items-center justify-center shrink-0 active:scale-95"
              >
                {isLoading ? <Loader2 className="w-6 h-6 animate-spin" /> : <Send className="w-6 h-6" />}
              </button>
            </form>
          </div>
          <div className="mt-4 text-center">
            <p className="text-[9px] text-slate-400 font-black uppercase tracking-[0.3em] flex items-center justify-center gap-3">
              <span className="flex items-center gap-1"><Layers className="w-3 h-3" /> Flash-Lite 2.5 Optimized</span>
              <span className="text-slate-200">|</span>
              <span className="flex items-center gap-1"><BrainCircuit className="w-3 h-3" /> Pro 3 Thinking Engine</span>
            </p>
          </div>
        </div>
      </main>

      {/* Live Voice Overlay */}
      {isLiveActive && (
        <div className="fixed inset-0 z-[100] bg-slate-950 flex flex-col items-center justify-center p-12 text-white text-center animate-in fade-in duration-700">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(37,99,235,0.2)_0%,transparent_70%)] animate-pulse" />
          <div className="relative mb-16">
            <div className="w-64 h-64 bg-blue-600/10 rounded-full animate-ping absolute inset-0 duration-[3000ms]" />
            <div className="w-64 h-64 bg-blue-600/20 rounded-full animate-ping absolute inset-0 delay-1000 duration-[2500ms]" />
            <div className="w-64 h-64 bg-blue-600 rounded-full flex items-center justify-center relative shadow-[0_0_80px_rgba(37,99,235,0.5)] border border-blue-400/30">
              <Mic className="w-24 h-24 text-white" />
            </div>
            <div className="absolute -top-4 -right-4 bg-indigo-500 px-4 py-2 rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-2xl border border-indigo-400">
              Real-time Active
            </div>
          </div>
          <h2 className="text-5xl font-black mb-6 tracking-tighter">Gemini Live</h2>
          <p className="text-slate-400 mb-16 max-w-lg text-lg font-medium leading-relaxed">
            Human-speed synthesis enabled. You can talk naturally about any topic, and Gemini will respond with low-latency native audio.
          </p>
          <div className="flex gap-6">
            <button 
              onClick={() => {
                setIsLiveActive(false);
                liveSessionRef.current?.close();
                audioContextRef.current?.close();
              }}
              className="bg-white/10 hover:bg-red-500/20 text-white border border-white/20 px-12 py-5 rounded-[2rem] font-black transition-all flex items-center gap-4 text-xl backdrop-blur-xl group hover:border-red-500/50"
            >
              <Phone className="w-6 h-6 rotate-[135deg] group-hover:animate-shake" /> End Call
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
