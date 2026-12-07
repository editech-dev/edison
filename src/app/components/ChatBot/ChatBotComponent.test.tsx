import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChatBotComponent from './ChatBootComponent';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CHAT_UNAVAILABLE_MESSAGE } from '@/app/utils/chat-messages';

describe('ChatBotComponent', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unknown url')));
  });

  it('renders chat toggle button initially', () => {
    render(<ChatBotComponent />);
    const toggleButton = screen.getByLabelText('Open chat assistant');
    expect(toggleButton).toBeInTheDocument();
  });

  it('opens chat window when toggle button is clicked', async () => {
    render(<ChatBotComponent />);
    const toggleButton = screen.getByLabelText('Open chat assistant');
    fireEvent.click(toggleButton);

    await waitFor(() => {
      const chatContainer = screen.getByRole('dialog', { name: 'Chat assistant' });
      expect(chatContainer).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Type your message...')).toBeInTheDocument();
    });
  });

  it('closes with Escape and gives the focus back to the open button', async () => {
    render(<ChatBotComponent />);
    fireEvent.click(screen.getByLabelText('Open chat assistant'));
    const input = await screen.findByPlaceholderText('Type your message...');
    await waitFor(() => expect(input).toHaveFocus());

    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' });

    const openButton = await screen.findByLabelText('Open chat assistant');
    await waitFor(() => expect(openButton).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('gives the focus back to the open button when minimized', async () => {
    render(<ChatBotComponent />);
    fireEvent.click(screen.getByLabelText('Open chat assistant'));
    fireEvent.click(await screen.findByLabelText('Minimize chat assistant'));
    await waitFor(() => expect(screen.getByLabelText('Open chat assistant')).toHaveFocus());
  });

  describe('sending messages', () => {
    const chatResponses: Array<() => Response> = [];

    beforeEach(() => {
      chatResponses.length = 0;
      vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => {
        if (url === '/api/chat') return Promise.resolve(chatResponses.shift()!());
        if (url === '/api/log-chat') return Promise.resolve(new Response('{}'));
        return Promise.reject(new Error('Unknown url'));
      }));
    });

    const send = async (text: string) => {
      fireEvent.click(screen.getByLabelText('Open chat assistant'));
      const input = await screen.findByPlaceholderText('Type your message...');
      fireEvent.change(input, { target: { value: text } });
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    };

    it('shows a readable message instead of an empty bubble when the server is unavailable', async () => {
      chatResponses.push(() => Response.json({ error: CHAT_UNAVAILABLE_MESSAGE }, { status: 503 }));
      vi.spyOn(console, 'error').mockImplementation(() => {});

      render(<ChatBotComponent />);
      await send('Hola');

      expect(await screen.findByText(`Error: ${CHAT_UNAVAILABLE_MESSAGE}`)).toBeInTheDocument();
    });

    const streamOf = (text: string) => () => new Response(text, { status: 200 });
    const bodyOf = (url: string, n = 0) => {
      const calls = vi.mocked(fetch).mock.calls.filter(([u]) => u === url);
      return JSON.parse(String((calls[n][1] as RequestInit).body));
    };

    it('never loads or sends a system prompt: the server composes it', async () => {
      chatResponses.push(streamOf('Edison usa TypeScript.'));
      render(<ChatBotComponent />);
      await send('¿Qué stack usa Edison?');

      expect(await screen.findByText('Edison usa TypeScript.')).toBeInTheDocument();
      expect(fetch).not.toHaveBeenCalledWith('/api/agent-context');
      const body = bodyOf('/api/chat');
      expect(body).toEqual({ messages: [{ role: 'user', content: '¿Qué stack usa Edison?' }] });
    });

    it('logs every turn of a session under the same UUID chatId', async () => {
      chatResponses.push(streamOf('Primera respuesta.'), streamOf('Segunda respuesta.'));
      render(<ChatBotComponent />);
      await send('Hola');
      await screen.findByText('Primera respuesta.');
      const input = screen.getByPlaceholderText('Type your message...');
      await waitFor(() => expect(input).not.toBeDisabled());
      fireEvent.change(input, { target: { value: 'Otra pregunta' } });
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
      await screen.findByText('Segunda respuesta.');

      await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([u]) => u === '/api/log-chat')).toHaveLength(2));
      const first = bodyOf('/api/log-chat', 0);
      const second = bodyOf('/api/log-chat', 1);
      expect(first.chatId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(second.chatId).toBe(first.chatId);
      expect(second.messages).toHaveLength(4);
    });

    it('limits the message length typed by the visitor', async () => {
      render(<ChatBotComponent />);
      fireEvent.click(screen.getByLabelText('Open chat assistant'));
      expect(await screen.findByPlaceholderText('Type your message...')).toHaveAttribute('maxLength', '2000');
    });
  });
});
