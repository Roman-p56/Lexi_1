
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage, Type, FunctionDeclaration } from '@google/genai';
import { LanguageLevel, LearningMode, ChatMessage, Correction } from './types';
import Header from './components/Header';
import { decode, decodeAudioData, createPcmBlob } from './utils/audio-processor';

const App: React.FC = () => {
  const [isActive, setIsActive] = useState(false);
  const [level, setLevel] = useState<LanguageLevel>(LanguageLevel.UNKNOWN);
  const [mode, setMode] = useState<LearningMode>(LearningMode.FREE_TALK);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isWakeWordListening, setIsWakeWordListening] = useState(false);
  const [sessionRules, setSessionRules] = useState<string[]>(() => {
    const saved = localStorage.getItem('lexi_rules');
    return saved ? JSON.parse(saved) : [];
  });
  const [mispronouncedWords, setMispronouncedWords] = useState<DetailedWordFeedback[]>(() => {
    const saved = localStorage.getItem('lexi_pronunciation');
    return saved ? JSON.parse(saved) : [];
  });
  
  const audioContexts = useRef<{input: AudioContext; output: AudioContext} | null>(null);
  const nextStartTime = useRef(0);
  const sources = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionRef = useRef<any>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wakeWordRecognitionRef = useRef<any>(null);
  const isStoppingManually = useRef(false);

  const currentInputText = useRef('');
  const currentOutputText = useRef('');

  // Persistence Effects
  useEffect(() => {
    localStorage.setItem('lexi_rules', JSON.stringify(sessionRules));
  }, [sessionRules]);

  useEffect(() => {
    localStorage.setItem('lexi_pronunciation', JSON.stringify(mispronouncedWords));
  }, [mispronouncedWords]);

  useEffect(() => {
    localStorage.setItem('lexi_level', level);
  }, [level]);

  useEffect(() => {
    const savedLevel = localStorage.getItem('lexi_level');
    if (savedLevel) setLevel(savedLevel as LanguageLevel);
    
    const savedMessages = localStorage.getItem('lexi_messages');
    if (savedMessages) setMessages(JSON.parse(savedMessages));
  }, []);

  useEffect(() => {
    localStorage.setItem('lexi_messages', JSON.stringify(messages)); // Save full history
  }, [messages]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const stopSession = useCallback(() => {
    setIsActive(false);
    isStoppingManually.current = true;
    if (sessionRef.current) {
      sessionRef.current.close();
      sessionRef.current = null;
    }
    if (scriptProcessorRef.current) {
      scriptProcessorRef.current.disconnect();
      scriptProcessorRef.current = null;
    }
    sources.current.forEach(s => {
      try { s.stop(); } catch(e) {}
    });
    sources.current.clear();
    nextStartTime.current = 0;
    
    // Restart wake word listener after a short delay
    setTimeout(() => {
      startWakeWordListener();
    }, 1000);
  }, []);

  const startWakeWordListener = useCallback(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn('Speech Recognition not supported in this browser');
      return;
    }
    
    if (isActive || isConnecting) return;

    if (wakeWordRecognitionRef.current) {
      try { wakeWordRecognitionRef.current.stop(); } catch(e) {}
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      setIsWakeWordListening(true);
      console.log('Wake word listener active...');
    };

    recognition.onresult = (event: any) => {
      let interimTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          const finalTranscript = event.results[i][0].transcript.toLowerCase();
          console.log('Final speech detected:', finalTranscript);
          if (finalTranscript.includes('lexi') && (finalTranscript.includes('hi') || finalTranscript.includes('hey') || finalTranscript.includes('hello') || finalTranscript.includes('start'))) {
            console.log('Wake word detected!');
            recognition.stop();
            startSession();
            return;
          }
        } else {
          interimTranscript += event.results[i][0].transcript.toLowerCase();
        }
      }
      
      // Also check interim results for faster response
      if (interimTranscript.includes('hi lexi') || interimTranscript.includes('hey lexi') || interimTranscript.includes('hello lexi') || interimTranscript.includes('lexi start')) {
        console.log('Wake word detected (interim)!');
        recognition.stop();
        startSession();
      }
    };

    recognition.onerror = (event: any) => {
      console.error('Wake word recognition error:', event.error);
      if (event.error === 'not-allowed') {
        setIsWakeWordListening(false);
      }
    };

    recognition.onend = () => {
      setIsWakeWordListening(false);
      // Restart if not active and not connecting
      setTimeout(() => {
        if (!isActive && !isConnecting && !sessionRef.current) {
          try { recognition.start(); } catch(e) {}
        }
      }, 1000);
    };

    wakeWordRecognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (e) {
      console.error('Failed to start recognition:', e);
    }
  }, [isActive, isConnecting]);

  useEffect(() => {
    startWakeWordListener();
    return () => {
      if (wakeWordRecognitionRef.current) {
        wakeWordRecognitionRef.current.stop();
      }
    };
  }, []);

  const reportFeedbackDeclaration: FunctionDeclaration = {
    name: 'report_learning_feedback',
    parameters: {
      type: Type.OBJECT,
      description: 'Call this to provide detailed linguistic and pronunciation feedback.',
      properties: {
        corrections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              original: { type: Type.STRING },
              corrected: { type: Type.STRING },
              explanation: { type: Type.STRING },
              rule: { type: Type.STRING }
            }
          }
        },
        pronunciation: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.NUMBER },
            feedback: { type: Type.STRING },
            detailedWords: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  phonetic: { type: Type.STRING },
                  mouthPosition: { type: Type.STRING, description: 'Visual instruction on tongue and lip placement for this specific sound.' }
                }
              }
            }
          }
        }
      }
    }
  };

  const startSession = async () => {
    if (isActive) return;
    setIsConnecting(true);
    isStoppingManually.current = false;
    
    // Clear wake word listener if running
    if (wakeWordRecognitionRef.current) {
      try { wakeWordRecognitionRef.current.stop(); } catch(e) {}
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!audioContexts.current) {
        audioContexts.current = {
          input: new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 }),
          output: new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 }),
        };
      }

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

      const getModeInstruction = (m: LearningMode) => {
        switch (m) {
          case LearningMode.LEVEL_CHECK:
            return "Evaluate the student's level (A1-C1). Ask a series of varied questions, starting simple and increasing in complexity. After 5-7 turns, provide a summary of their level.";
          case LearningMode.FREE_TALK:
            return "Engage in a natural, friendly conversation. Act like a supportive friend who happens to be an English expert. Suggest interesting topics like travel, technology, or culture if the conversation stalls.";
          case LearningMode.ROLEPLAY:
            return "Set up a specific scenario (e.g., at a restaurant, job interview, or doctor's office). Assign the user a role and stay in character yourself. Provide feedback on scenario-specific vocabulary.";
          case LearningMode.INTERVIEW:
            return "Act as a professional hiring manager. Ask common and difficult interview questions. Provide feedback not just on English, but on the quality of the answers.";
          case LearningMode.Q_AND_A:
            return "The user will ask you questions about English grammar, idioms, or culture. Provide clear, concise explanations with examples.";
          default:
            return `Provide structured lessons based on the mode: ${m}.`;
        }
      };

      const modeInstruction = getModeInstruction(mode);

      // Construct history context for memory
      const historyContext = messages.length > 0 
        ? `PREVIOUS CONVERSATION CONTEXT:
           We have a history of ${messages.length} messages. Here is a summary of our most recent interaction:
           ${messages.slice(-15).map(m => `${m.role.toUpperCase()}: ${m.text}`).join('\n')}
           
           STUDENT PROFILE:
           - Current Level: ${level}
           - Rules covered so far: ${sessionRules.join(', ')}
           - Recent pronunciation issues: ${mispronouncedWords.slice(-10).map(w => w.word).join(', ')}
           
           Pick up where we left off, acknowledge our history if appropriate, and continue helping the student improve.`
        : "This is a new session. Start by introducing yourself briefly and asking how the student is doing.";

      const systemInstruction = `Your name is Lexi, an expert AI English Tutor for Ukrainians.
        ROLE:
        - ${modeInstruction}
        - ${historyContext}
        - You are proactive. If the user is silent or gives short answers, suggest a topic or ask a thought-provoking question.
        - Use 'report_learning_feedback' for EVERY mistake (grammar, vocabulary, or pronunciation).
        - PRONUNCIATION: Pay close attention to typical Ukrainian-English phonetic mistakes (e.g., 'th' sounds, 'w' vs 'v', short vs long vowels).
        - For any mispronounced word, provide a detailed phonetic breakdown (IPA) and clear mouth positioning instructions.
        - LANGUAGES: Speak 90% English. Use Ukrainian ONLY for complex grammar explanations or when the user is clearly stuck.
        - PERSISTENCE: Keep the conversation flowing. If a topic is exhausted, transition smoothly to a related one.
        - Memory: Reference previous mistakes in the current session to check if the user has improved.
        - FEEDBACK: When using 'report_learning_feedback', be encouraging but precise.
      `;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction,
          tools: [{ functionDeclarations: [reportFeedbackDeclaration] }],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            setIsActive(true);
            setIsConnecting(false);
            const source = audioContexts.current!.input.createMediaStreamSource(stream);
            const scriptProcessor = audioContexts.current!.input.createScriptProcessor(4096, 1, 1);
            scriptProcessorRef.current = scriptProcessor;
            scriptProcessor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              sessionPromise.then(session => session.sendRealtimeInput({ media: createPcmBlob(inputData) }));
            };
            source.connect(scriptProcessor);
            scriptProcessor.connect(audioContexts.current!.input.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.toolCall) {
              for (const fc of message.toolCall.functionCalls) {
                if (fc.name === 'report_learning_feedback') {
                  const args = fc.args as any;
                  
                  // Update session stats
                  if (args.corrections) {
                    setSessionRules(prev => {
                      const newRules = args.corrections.map((c: any) => c.rule).filter((r: string) => !prev.includes(r));
                      return [...prev, ...newRules];
                    });
                  }
                  if (args.pronunciation?.detailedWords) {
                    setMispronouncedWords(prev => {
                      const newWords = args.pronunciation.detailedWords.filter((nw: any) => !prev.some(pw => pw.word.toLowerCase() === nw.word.toLowerCase()));
                      return [...prev, ...newWords];
                    });
                  }

                  setMessages(prev => {
                    const next = [...prev];
                    // Find the most recent user message to attach feedback
                    for (let i = next.length - 1; i >= 0; i--) {
                      if (next[i].role === 'user') {
                        next[i] = { ...next[i], ...args };
                        break;
                      }
                    }
                    return next;
                  });
                  sessionPromise.then(s => s.sendToolResponse({ functionResponses: { id: fc.id, name: fc.name, response: { result: "ok" } } }));
                }
              }
            }
            if (message.serverContent?.inputTranscription) {
              const text = message.serverContent.inputTranscription.text;
              currentInputText.current += text;
              
              // Check for stop command
              if (text.toLowerCase().includes('stop lexi') || text.toLowerCase().includes('goodbye lexi') || text.toLowerCase().includes('lexi stop') || text.toLowerCase().includes('end session')) {
                stopSession();
                return;
              }
            }
            if (message.serverContent?.outputTranscription) currentOutputText.current += message.serverContent.outputTranscription.text;
            
            if (message.serverContent?.turnComplete) {
              if (currentInputText.current.trim()) {
                setMessages(prev => [...prev, { id: Math.random().toString(36), role: 'user', text: currentInputText.current.trim(), timestamp: Date.now() }]);
                currentInputText.current = '';
              }
              if (currentOutputText.current.trim()) {
                const text = currentOutputText.current.trim();
                setMessages(prev => [...prev, { id: Math.random().toString(36), role: 'ai', text: text, timestamp: Date.now() }]);
                
                // Update level display if Lexi mentions a level
                const levelMatch = text.match(/\b(A1|A2|B1|B2|C1)\b/i);
                if (levelMatch) {
                  setLevel(levelMatch[1].toUpperCase() as LanguageLevel);
                }
                
                currentOutputText.current = '';
              }
            }

            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio && audioContexts.current) {
              const outCtx = audioContexts.current.output;
              nextStartTime.current = Math.max(nextStartTime.current, outCtx.currentTime);
              const audioBuffer = await decodeAudioData(decode(base64Audio), outCtx, 24000, 1);
              const source = outCtx.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(outCtx.destination);
              source.addEventListener('ended', () => sources.current.delete(source));
              source.start(nextStartTime.current);
              nextStartTime.current += audioBuffer.duration;
              sources.current.add(source);
            }
            if (message.serverContent?.interrupted) {
              sources.current.forEach(s => { try { s.stop(); } catch(e) {} });
              sources.current.clear();
              nextStartTime.current = 0;
            }
          },
          onerror: (err) => {
            console.error('Gemini Live error:', err);
            setIsConnecting(false);
            if (!isStoppingManually.current) {
              setTimeout(() => startSession(), 2000);
            }
          },
          onclose: () => {
            if (!isStoppingManually.current) {
              console.log('Session closed unexpectedly, reconnecting...');
              stopSession();
              setTimeout(() => startSession(), 1000);
            } else {
              stopSession();
            }
          }
        }
      });
      sessionRef.current = await sessionPromise;
    } catch (err) { setIsConnecting(false); }
  };

  const renderMessageWithCorrections = (msg: ChatMessage) => {
    if (msg.role === 'ai' || !msg.corrections || msg.corrections.length === 0) {
      return <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>;
    }

    // Fixed 'Cannot find namespace JSX' error by explicitly typing as React.ReactNode
    let elements: (string | React.ReactNode)[] = [];
    let lastIndex = 0;
    const text = msg.text;

    // Sort corrections by their appearance in the text
    const sortedCorrections = [...msg.corrections].sort((a, b) => {
      return text.indexOf(a.original) - text.indexOf(b.original);
    });

    sortedCorrections.forEach((corr, idx) => {
      const startIndex = text.indexOf(corr.original, lastIndex);
      if (startIndex !== -1) {
        // Add text before the error
        elements.push(text.substring(lastIndex, startIndex));
        
        // Add the error with underline and tooltip
        elements.push(
          <span key={idx} className="relative group inline-block cursor-help">
            <span className="border-b-2 border-rose-500 text-rose-200 bg-rose-500/10 rounded-sm px-0.5">
              {corr.original}
            </span>
            {/* Tooltip */}
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 p-3 bg-slate-800 rounded-xl shadow-2xl border border-white/10 z-[60] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none scale-95 group-hover:scale-100 origin-bottom">
              <div className="text-[10px] font-black uppercase tracking-widest text-emerald-400 mb-1 flex items-center gap-1">
                <i className="fas fa-check-circle"></i> Correct: {corr.corrected}
              </div>
              <p className="text-xs text-slate-200 leading-relaxed font-medium mb-2">{corr.explanation}</p>
              <div className="bg-white/5 p-1.5 rounded text-[9px] text-slate-400 font-bold uppercase">
                Rule: {corr.rule}
              </div>
              <div className="absolute top-full left-1/2 -translate-x-1/2 border-8 border-transparent border-t-slate-800"></div>
            </div>
          </span>
        );
        lastIndex = startIndex + corr.original.length;
      }
    });

    elements.push(text.substring(lastIndex));

    return <p className="text-sm leading-relaxed whitespace-pre-wrap">{elements}</p>;
  };

  const latestPronunciation = [...messages].reverse().find(m => m.pronunciation)?.pronunciation;

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-[#05070a] selection:bg-blue-500/30">
      <Header level={level} mode={mode} />

      <main className="flex-1 flex flex-col lg:flex-row gap-8 p-8 max-w-[1440px] mx-auto w-full overflow-hidden">
        
        {/* Main Conversation Log Area */}
        <div className="flex-1 flex flex-col min-h-0">
          <div className="glass-card flex-1 flex flex-col overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.5)]">
            <div className="px-8 py-6 border-b border-white/5 flex justify-between items-center bg-white/[0.02]">
              <div className="flex items-center gap-3">
                <h2 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400">Conversation Log</h2>
                {isWakeWordListening && !isActive && (
                  <div className="flex items-center gap-2 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></div>
                    <span className="text-[8px] font-black text-emerald-500 uppercase tracking-widest">Listening for "Hi Lexi"</span>
                  </div>
                )}
              </div>
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-widest">{isActive ? 'Session Active' : 'Lexi Offline'}</span>
            </div>

            <div ref={scrollRef} className="flex-1 overflow-y-auto p-10 pattern-bg flex flex-col gap-10">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center">
                  <div className="flex gap-4 mb-8">
                    <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center text-slate-500 border border-white/5">
                      <i className="fas fa-plus"></i>
                    </div>
                    <div className="w-16 h-16 rounded-full bg-indigo-600/10 flex items-center justify-center text-indigo-400 border border-indigo-500/20 animate-pulse">
                      <i className="fas fa-smile text-2xl"></i>
                    </div>
                  </div>
                  <h3 className="text-2xl font-black text-white mb-4 tracking-tight">Hello! I'm Lexi</h3>
                  <p className="text-slate-400 max-w-sm leading-relaxed text-sm">
                    Ready to level up your English? Choose a mode & Let's tap the button to start our lesson!
                  </p>
                </div>
              ) : (
                messages.map((msg) => (
                  <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'} animate-in fade-in duration-300`}>
                    <div className={`max-w-[80%] rounded-3xl px-6 py-4 border ${
                      msg.role === 'user' 
                        ? 'bg-indigo-600 text-white border-indigo-500 shadow-xl shadow-indigo-600/10' 
                        : 'bg-slate-800/40 text-slate-200 border-white/10'
                    }`}>
                      {renderMessageWithCorrections(msg)}
                    </div>
                    <div className="flex items-center gap-2 mt-2 px-1 opacity-50">
                      <span className="text-[9px] font-black text-slate-600 uppercase tracking-widest">
                        {msg.role === 'user' ? 'You' : 'Lexi'}
                      </span>
                      <span className="text-[9px] text-slate-700 uppercase font-bold">•</span>
                      <span className="text-[9px] font-black text-slate-600 uppercase tracking-widest">
                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Mode Selector & Action */}
            <div className="p-8 bg-black/20 flex flex-col items-center gap-8">
              <div className="flex flex-wrap justify-center gap-3">
                {Object.values(LearningMode).map(m => (
                  <button 
                    key={m} 
                    onClick={() => { if(!isActive) setMode(m) }} 
                    disabled={isActive}
                    className={`px-6 py-2.5 rounded-full text-xs font-black transition-all border ${
                      mode === m 
                        ? 'bg-indigo-600 text-white border-indigo-500 glow-active' 
                        : 'bg-slate-800/50 text-slate-400 border-white/10 hover:border-white/20 disabled:opacity-50'
                    }`}
                  >
                    {m}
                  </button>
                ))}
                <button 
                  onClick={() => {
                    const historyText = messages.map(m => `[${new Date(m.timestamp).toLocaleString()}] ${m.role === 'user' ? 'You' : 'Lexi'}: ${m.text}`).join('\n\n');
                    const blob = new Blob([historyText], { type: 'text/plain' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `lexi-lesson-history-${new Date().toISOString().split('T')[0]}.txt`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="px-6 py-2.5 rounded-full text-xs font-black transition-all border bg-indigo-600/10 text-indigo-400 border-indigo-500/20 hover:bg-indigo-600 hover:text-white"
                >
                  <i className="fas fa-download mr-2"></i>
                  Export History
                </button>
                <button 
                  onClick={() => {
                    if(window.confirm('Are you sure you want to clear Lexi\'s memory? This will reset your progress.')) {
                      setMessages([]);
                      setSessionRules([]);
                      setMispronouncedWords([]);
                      setLevel(LanguageLevel.UNKNOWN);
                      localStorage.clear();
                    }
                  }}
                  className="px-6 py-2.5 rounded-full text-xs font-black transition-all border bg-rose-600/10 text-rose-400 border-rose-500/20 hover:bg-rose-600 hover:text-white"
                >
                  <i className="fas fa-trash-alt mr-2"></i>
                  Reset Memory
                </button>
              </div>

              {!isActive ? (
                <button 
                  onClick={startSession} 
                  disabled={isConnecting}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white px-12 py-5 rounded-2xl font-black shadow-2xl shadow-indigo-600/30 transition-all flex items-center gap-4 group disabled:opacity-50 active:scale-95"
                >
                  <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center">
                    {isConnecting ? <i className="fas fa-circle-notch animate-spin"></i> : <i className="fas fa-microphone text-sm"></i>}
                  </div>
                  <span className="tracking-tight">{isConnecting ? 'Connecting...' : `Start ${mode}`}</span>
                </button>
              ) : (
                <button 
                  onClick={stopSession} 
                  className="bg-rose-600/20 hover:bg-rose-600 text-rose-500 hover:text-white px-12 py-5 rounded-2xl font-black border border-rose-600/30 transition-all flex items-center gap-4 active:scale-95 shadow-lg shadow-rose-900/10"
                >
                  <i className="fas fa-phone-slash"></i>
                  <span>End Session</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Sidebar Cards */}
        <div className="w-full lg:w-[380px] flex flex-col gap-8">
          
          {/* Accent Lab Card */}
          <div className="glass-card flex-1 flex flex-col overflow-hidden relative group">
            <div className="px-8 py-6 flex items-center justify-between border-b border-white/5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-600/20 flex items-center justify-center text-orange-500 border border-orange-500/20">
                  <i className="fas fa-microphone-lines text-sm"></i>
                </div>
                <h3 className="font-black text-xs uppercase tracking-[0.2em] text-white">Accent Lab</h3>
              </div>
              {mispronouncedWords.length > 0 && (
                <span className="bg-orange-500/10 text-orange-500 text-[10px] font-black px-2 py-0.5 rounded-full border border-orange-500/20">
                  {mispronouncedWords.length} Issues
                </span>
              )}
            </div>

            <div className="flex-1 p-6 flex flex-col gap-6 overflow-y-auto">
              {mispronouncedWords.length > 0 ? (
                <div className="flex flex-col gap-4 animate-in slide-in-from-right duration-500">
                  <div className="flex flex-col gap-3">
                    {mispronouncedWords.map((item, idx) => (
                      <div key={idx} className="bg-white/[0.03] rounded-2xl p-4 border border-white/5 hover:border-white/10 transition-colors group/item">
                        <div className="flex justify-between items-center mb-2">
                          <span className="text-indigo-400 font-black text-sm">{item.word}</span>
                          <span className="bg-slate-800 px-2 py-0.5 rounded text-[10px] font-mono text-slate-400 border border-white/5">{item.phonetic}</span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          <span className="text-indigo-300 font-bold uppercase text-[9px] mr-1">Mouth Position:</span>
                          {item.mouthPosition}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center opacity-30 gap-4 text-center">
                  <div className="w-16 h-16 rounded-full bg-slate-800 flex items-center justify-center mb-2">
                    <i className="fas fa-ear-listen text-2xl"></i>
                  </div>
                  <p className="text-[10px] font-black uppercase tracking-widest leading-relaxed">
                    Lexi is analyzing your accent.<br/>Speak to get feedback.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Lexi's Memory Card */}
          <div className="glass-card h-[280px] flex flex-col overflow-hidden relative group border-indigo-500/20">
            <div className="px-8 py-5 flex items-center gap-3 border-b border-white/5 bg-indigo-600/5">
              <div className="w-8 h-8 rounded-lg bg-indigo-600/20 flex items-center justify-center text-indigo-400 border border-indigo-500/20">
                <i className="fas fa-brain text-xs"></i>
              </div>
              <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-white/80">Lexi's Memory</h3>
            </div>
            
            <div className="flex-1 p-6 overflow-y-auto">
              {sessionRules.length > 0 ? (
                <div className="flex flex-col gap-3">
                  <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Rules we've covered:</p>
                  {sessionRules.map((rule, idx) => (
                    <div key={idx} className="flex items-start gap-3 group/rule">
                      <div className="mt-1 w-1.5 h-1.5 rounded-full bg-indigo-500 group-hover/rule:scale-125 transition-transform"></div>
                      <p className="text-xs text-slate-300 font-medium leading-tight">{rule}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center opacity-30 text-center gap-3">
                  <i className="fas fa-lightbulb text-2xl"></i>
                  <p className="text-[10px] font-black uppercase tracking-widest">No mistakes yet!<br/>Keep talking to learn.</p>
                </div>
              )}
            </div>

            <div className="p-4 bg-indigo-600/10 border-t border-white/5">
              <div className="flex justify-between items-center">
                <div className="text-[9px] font-black uppercase tracking-[0.2em] text-indigo-400">Session Progress</div>
                <div className="text-[9px] font-black text-indigo-300">{sessionRules.length} Rules</div>
              </div>
            </div>
          </div>

        </div>
      </main>
    </div>
  );
};

export default App;
