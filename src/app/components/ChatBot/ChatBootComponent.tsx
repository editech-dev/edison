"use client";
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { FaComment, FaMinus, FaCloud } from 'react-icons/fa';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CHAT_UNAVAILABLE_MESSAGE, STREAM_ERROR_NOTICE } from '@/app/utils/chat-messages';
import { generateVisitorId } from '@/app/utils/visitor-id';

// The server composes CyberStack's prompt; the browser only sends the latest turns, within the API limits.
const MAX_SENT_MESSAGES = 30;
const MAX_INPUT_CHARS = 2000;

// Latest turns only, starting with a user turn (Gemini expects the conversation to open with the user).
const recentTurns = <T extends { role: string }>(all: T[], max: number) => {
  const recent = all.slice(-max);
  while (recent.length > 1 && recent[0].role !== 'user') recent.shift();
  return recent;
};

// --- Interfaces ---
interface Message {
  role: 'user' | 'assistant';
  content: string;
}

export default function ChatBotComponent() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [userInput, setUserInput] = useState('');
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // After closing, the focus goes back to the open button (it mounts once the exit animation ends).
  const restoreFocusRef = useRef(false);


  // One id per chat session: every turn updates the same stored conversation.
  const chatIdRef = useRef<string | null>(null);
  const getChatId = () => (chatIdRef.current ??= generateVisitorId());

  // --- Textarea auto-resize ---
  useEffect(() => {
    const inputField = textareaRef.current;
    if (inputField) {
      inputField.style.height = 'auto';
      inputField.style.height = `${Math.min(inputField.scrollHeight, 150)}px`;
    }
  }, [userInput]);

  // --- Scroll to bottom ---
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [messages]);

  // --- Auto focus textarea on open ---
  // The panel mounts after the button's exit animation, so the input is focused when it appears.
  // Stable callback: React calls it only when the textarea mounts or unmounts, never on every render.
  const attachTextarea = useCallback((textarea: HTMLTextAreaElement | null) => {
    textareaRef.current = textarea;
    textarea?.focus();
  }, []);

  const handleOpenChat = () => {
    if (isOpen) restoreFocusRef.current = true;
    setIsOpen(!isOpen);
  };

  // Keep the focus in the input once an answer ends (it is read-only, not disabled, while loading).
  useEffect(() => {
    if (!isLoading && isOpen && document.activeElement === document.body) textareaRef.current?.focus();
  }, [isLoading, isOpen]);

  // --- Send Message ---
  const handleSendMessage = async () => {
    if (userInput.trim() === '' || isLoading) return;

    const newUserMessage: Message = { role: 'user', content: userInput };
    const currentMessages = [...messages, newUserMessage];
    setMessages(currentMessages);
    setUserInput('');
    setIsLoading(true);
    setMessages(prev => [...prev, { role: 'assistant', content: '...' }]);

    try {
      let assistantResponse = '';

      // Cloud model (gemini-flash-lite-latest) through /api/chat.
      const streamFromCloud = async (): Promise<string> => {
          const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: recentTurns(currentMessages, MAX_SENT_MESSAGES) })
          });

          if (!response.ok) {
             const errText = await response.text();
             let serverMessage = '';
             try {
               serverMessage = JSON.parse(errText).error ?? '';
             } catch {
               serverMessage = errText;
             }
             throw new Error(serverMessage || CHAT_UNAVAILABLE_MESSAGE);
          }

          const reader = response.body?.getReader();
          const decoder = new TextDecoder();
          if (!reader) {
            throw new Error("No reader available on response body.");
          }

          setMessages(prev => {
            const updated = [...prev];
            const lastIndex = updated.length - 1;
            if (updated[lastIndex].content === '...') {
              updated[lastIndex] = { role: 'assistant', content: '' };
            }
            return updated;
          });

          let accumulatedResponse = '';
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            const chunk = decoder.decode(value, { stream: true });
            accumulatedResponse += chunk;

            setMessages(prev => {
              const updated = [...prev];
              const lastIndex = updated.length - 1;
              updated[lastIndex] = { role: 'assistant', content: accumulatedResponse };
              return updated;
            });
          }
        
          if (!accumulatedResponse.trim()) {
            throw new Error(CHAT_UNAVAILABLE_MESSAGE);
          }
          return accumulatedResponse;
      };

      assistantResponse = await streamFromCloud();

      setMessages(prev => {
        const updatedMessages = [...prev];

        fetch('/api/log-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chatId: getChatId(), messages: updatedMessages.slice(-60) })
        }).catch(err => console.error("Error logging chat:", err));

        return updatedMessages;
      });

    } catch (error: any) {
      console.error('Chat Error:', error);
      setMessages(prev => {
        const updated = [...prev];
        const last = updated[updated.length - 1];
        if (last?.role === 'assistant') {
          // Never leave an empty bubble: replace the placeholder, or flag a partial answer.
          const partial = last.content !== '...' && last.content.trim() !== '';
          updated[updated.length - 1] = {
            ...last,
            content: partial ? `${last.content}${STREAM_ERROR_NOTICE}` : `Error: ${error?.message || CHAT_UNAVAILABLE_MESSAGE}`,
          };
        }
        return updated;
      });
    } finally {
  setIsLoading(false);
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50 no-print">
      <AnimatePresence mode="wait">
        {!isOpen ? (
          <motion.button
            key="chat-button"
            ref={(button) => {
              if (button && restoreFocusRef.current) {
                restoreFocusRef.current = false;
                button.focus();
              }
            }}
            onClick={handleOpenChat}
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.85, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="w-14 h-14 rounded-full bg-zinc-950 border border-green-500/40 text-green-400 flex items-center justify-center shadow-[0_0_15px_rgba(34,197,94,0.2)] hover:shadow-[0_0_20px_rgba(34,197,94,0.4)] hover:text-green-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-green-400 focus-visible:ring-offset-black cursor-pointer"
            aria-label="Open chat assistant"
            aria-expanded={isOpen}
            aria-controls="chat-assistant-container"
          >
            <FaComment className="w-6 h-6" aria-hidden="true" />
          </motion.button>
        ) : (
          <motion.div
            key="chat-window"
            id="chat-assistant-container"
            initial={{ opacity: 0, y: 30, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.95 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            role="dialog"
            aria-label="Chat assistant"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                handleOpenChat();
              }
            }}
            className="w-[calc(100vw-3rem)] max-w-[360px] md:max-w-[400px] h-[min(500px,calc(100dvh-6rem))] rounded-2xl border bg-zinc-950/90 backdrop-blur-md overflow-hidden flex flex-col transition-[border-color,box-shadow] duration-300 border-green-500/30 shadow-[0_0_30px_rgba(34,197,94,0.18)]"
          >
            {/* Header */}
            <div className="flex flex-col border-b border-zinc-800/80 bg-zinc-900/40 p-4 gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {/* Glowing active model status indicator */}
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 bg-green-400"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                  </span>
                  <h2 className="font-semibold text-green-400 text-sm tracking-wide">CyberStack Assistant</h2>
                </div>
                
                <button
                  onClick={handleOpenChat}
                  className="text-zinc-400 hover:text-green-400 transition-colors p-1.5 rounded-full hover:bg-zinc-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400 cursor-pointer"
                  aria-label="Minimize chat assistant"
                >
                  <FaMinus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Active model badge */}
              <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900/60 border border-zinc-800 text-[11px] text-zinc-400">
                    <FaCloud className="w-3 h-3 text-zinc-500" aria-hidden="true" />
                    <span>Cloud Mode</span>
                  </div>
              </div>
            </div>

            {/* Message Stream */}
            <div
              ref={chatContainerRef}
              role="log"
              aria-live="polite"
              // While streaming, screen readers wait and then read the finished answer once.
              aria-busy={isLoading}
              className="flex-grow p-4 overflow-y-auto space-y-4 no-scrollbar"
            >
              {messages.length === 0 && (
                <div className="text-zinc-400 text-xs italic text-center mt-8">
                  Ask me anything about Edison&apos;s background, projects, or expertise.
                </div>
              )}
              {messages.map((msg, index) => (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25 }}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-lg p-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-green-950/30 border border-green-500/20 text-green-300 shadow-[0_2px_8px_rgba(34,197,94,0.05)]'
                        : 'bg-zinc-900/60 border border-zinc-800/60 text-zinc-200 shadow-[0_2px_8px_rgba(0,0,0,0.2)]'
                    }`}
                  >
                    <strong className="block text-[10px] uppercase tracking-wider mb-1 opacity-70">
                      {msg.role === 'user' ? 'You' : 'CyberStack'}
                    </strong>
                    {msg.content === '...' ? (
                      <span className="animate-pulse flex space-x-1 items-center">
                        <span className="sr-only">CyberStack is typing</span>
                        <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                      </span>
                    ) : (
                      <div className="prose prose-invert prose-xs max-w-none prose-p:my-1 prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>

            <p className="sr-only" role="status">
              {isLoading ? 'CyberStack is responding…' : ''}
            </p>

            {/* Input Footer */}
            <div className="p-3 border-t border-zinc-800/80 bg-zinc-900/20">
              <div className="flex gap-2 items-end bg-zinc-900/40 border border-zinc-800/80 rounded-xl px-3 py-2 focus-within:border-green-400 focus-within:ring-1 focus-within:ring-green-500/20 transition-all duration-300">
                <textarea
                  ref={attachTextarea}
                  value={userInput}
                  onChange={(e) => setUserInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder="Type your message..."
                  aria-label="Type your message"
                  rows={1}
                  maxLength={MAX_INPUT_CHARS}
                  readOnly={isLoading}
                  aria-busy={isLoading}
                  className="flex-grow bg-transparent text-sm text-zinc-100 outline-none resize-none max-h-32 min-h-[20px] placeholder-zinc-650 no-scrollbar py-0.5 focus:outline-none"
                />
                <button
                  onClick={handleSendMessage}
                  aria-busy={isLoading}
                  disabled={isLoading || userInput.trim() === ''}
                  className="px-3.5 py-1.5 rounded-lg bg-green-500/10 border border-green-500/30 text-green-400 text-xs font-semibold hover:bg-green-500/20 hover:text-green-300 disabled:opacity-30 disabled:hover:bg-green-500/10 disabled:hover:text-green-400 disabled:cursor-not-allowed transition-all duration-300 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-zinc-900"
                >
                  Send
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}