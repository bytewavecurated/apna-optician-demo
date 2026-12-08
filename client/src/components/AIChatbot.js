import React, { useState, useRef, useEffect } from 'react';
import { FiMessageSquare, FiX, FiSend, FiUser, FiMessageCircle } from 'react-icons/fi';
import { useAuth } from '../contexts/AuthContext';
import { API_BASE_URL } from '../services/api';

const AIChatbot = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 1,
      text: "Hi! I'm the Apna Optician assistant. Ask about orders, returns, payments or products.", // backend decides the brain; the chip under each reply says which
      sender: 'bot',
      timestamp: new Date(),
    },
  ]);
  const [inputMessage, setInputMessage] = useState('');
  const messagesEndRef = useRef(null);
  const { user, seller, isAuthenticated } = useAuth();

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = async () => {
    if (!inputMessage.trim()) return;

    const userMessage = {
      id: messages.length + 1,
      text: inputMessage,
      sender: 'user',
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputMessage('');

    /*
     * The backend answers — the GO-LIVE brief's §2 point was precise: this
     * widget had a setTimeout pretending, and the real responder
     * (/api/chatbot/message: OpenAI when configured, the KNOWLEDGE-BASE
     * rules otherwise) was never called. Now the call is the path, and the
     * response carries a source chip so nobody is told a rule-matcher is a
     * neural net. When the network or server is down the chat says so.
     */
    const local = inputMessage.trim();
    fetch(`${API_BASE_URL}/chatbot/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: local,
        userContext: {
          signedIn: Boolean(user || seller || isAuthenticated),
          role: seller ? 'seller' : isAuthenticated ? 'customer' : 'guest',
        },
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        const botMessage = {
          id: Date.now(),
          text:
            d?.data?.message ||
            (d?.message
              ? String(d.message)
              : 'I could not reach the assistant right now — try the Help centre, or email support.'),
          sender: 'bot',
          timestamp: new Date(),
          source: d?.data?.source || 'offline',
        };
        setMessages((prev) => [...prev, botMessage]);
      })
      .catch(() => {
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now(),
            text: 'The assistant is offline (network). Please try once more — or reach us from the Contact page.',
            sender: 'bot',
            timestamp: new Date(),
            source: 'offline',
          },
        ]);
      });
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <>
      {/* Chat Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        style={{
          position: 'fixed',
          bottom: '20px',
          right: 'clamp(12px, 2vw, 20px)',
          width: '60px',
          height: '60px',
          borderRadius: '50%',
          background: 'var(--primary)',
          color: 'var(--text-white)',
          border: 'none',
          cursor: 'pointer',
          boxShadow: 'var(--shadow-lg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 999,
          transition: 'transform 0.2s',
        }}
        onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.1)')}
        onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
      >
        {isOpen ? <FiX size={24} /> : <FiMessageSquare size={24} />}
      </button>

      {/* Chat Window */}
      {isOpen && (
        <div
          style={{
            position: 'fixed',
            bottom: '90px',
            right: 'clamp(12px, 2vw, 20px)',
            /* Width is capped to the viewport so the panel never hangs off
               the left edge of a small phone. */
            width: 'min(380px, calc(100vw - 32px))',
            height: 'min(500px, calc(100dvh - 120px))',
            background: 'var(--bg-white)',
            borderRadius: 'var(--radius)',
            boxShadow: 'var(--shadow-lg)',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 998,
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div
            style={{
              background: 'var(--primary)',
              color: 'var(--text-white)',
              padding: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <FiMessageCircle size={24} />
            <div>
              <div style={{ fontWeight: 600, fontSize: '16px' }}>Apna Optician AI Assistant</div>
              <div style={{ fontSize: '12px', opacity: 0.9 }}>
                {isAuthenticated ? 'Online' : 'Login for personalized help'}
              </div>
            </div>
          </div>

          {/* Messages */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            {messages.map((message) => (
              <div
                key={message.id}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  flexDirection: message.sender === 'user' ? 'row-reverse' : 'row',
                }}
              >
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    background: message.sender === 'user' ? 'var(--secondary)' : 'var(--primary)',
                    color: 'var(--text-white)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {message.sender === 'user' ? <FiUser size={16} /> : <FiMessageCircle size={16} />}
                </div>
                <div
                  style={{
                    background: message.sender === 'user' ? 'var(--primary-light)' : 'var(--bg-subtle)',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius)',
                    maxWidth: '70%',
                    fontSize: '14px',
                    lineHeight: '1.5',
                  }}
                >
                  {message.text}
                  {message.sender === 'bot' && message.source && (
                    <div style={{ marginTop: 6, fontSize: 10, opacity: 0.65, letterSpacing: 0.3 }}>
                      {message.source === 'openai'
                        ? 'AI assistant'
                        : message.source === 'knowledge-base'
                          ? 'Help-centre assistant'
                          : 'offline'}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div
            style={{
              padding: '16px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              gap: '8px',
            }}
          >
            <input
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="Type your message..."
              style={{
                flex: 1,
                padding: '10px 14px',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '14px',
                outline: 'none',
              }}
            />
            <button
              onClick={handleSendMessage}
              disabled={!inputMessage.trim()}
              style={{
                width: '40px',
                height: '40px',
                borderRadius: 'var(--radius-md)',
                background: inputMessage.trim() ? 'var(--primary)' : 'var(--border)',
                color: 'var(--text-white)',
                border: 'none',
                cursor: inputMessage.trim() ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FiSend size={18} />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default AIChatbot;
