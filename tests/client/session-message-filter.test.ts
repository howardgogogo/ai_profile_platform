// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { visibleAssistantContent, visibleSessionMessages } from '../../packages/client/src/lib/api'

describe('visibleSessionMessages', () => {
  it('keeps user and final assistant messages', () => {
    const messages = visibleSessionMessages([
      { role: 'user', content: ' hello ', timestamp: null },
      { role: 'assistant', content: 'final answer', timestamp: null },
    ])

    expect(messages.map(msg => msg.content)).toEqual([' hello ', 'final answer'])
  })

  it('hides tool and assistant tool-call messages', () => {
    const messages = visibleSessionMessages([
      { role: 'assistant', content: 'calling tool', timestamp: null, finish_reason: 'tool_calls' },
      { role: 'assistant', content: 'tool payload', timestamp: null, tool_calls: [{ id: 'call-1' }] },
      { role: 'assistant', content: 'serialized tool payload', timestamp: null, tool_calls: JSON.stringify([{ id: 'call-2' }]) },
      { role: 'tool', content: 'tool output', timestamp: null },
      { role: 'assistant', content: 'final answer', timestamp: null },
    ])

    expect(messages.map(msg => msg.content)).toEqual(['final answer'])
  })

  it('hides reasoning-only messages and strips thinking blocks from final answers', () => {
    const messages = visibleSessionMessages([
      { role: 'assistant', content: '<think>private reasoning</think>', timestamp: null },
      { role: 'assistant', content: '<think>private reasoning</think>final answer', timestamp: null },
    ])

    expect(messages.map(msg => msg.content)).toEqual(['final answer'])
  })

  it('extracts only text blocks from serialized Anthropic content arrays', () => {
    const content = JSON.stringify([
      { type: 'thinking', thinking: 'private reasoning' },
      { type: 'tool_use', id: 'call-1', name: 'search', input: { query: 'x' } },
      { type: 'text', text: 'final answer' },
    ])

    const messages = visibleSessionMessages([
      { role: 'assistant', content, timestamp: null },
    ])

    expect(messages.map(msg => msg.content)).toEqual(['final answer'])
  })

  it('filters the reported gold-price session down to the final result', () => {
    const messages = visibleSessionMessages([
      { id: 366, role: 'user', content: '今天金价是多少', timestamp: 1779696817 },
      { id: 367, role: 'assistant', content: '', timestamp: 1779696843, finish_reason: 'tool_calls', tool_calls: [{ id: 'call_function_h1ugiwxdhlv1_1' }], reasoning: '用户在问金价。' },
      { id: 368, role: 'tool', content: '{"success":true}', timestamp: 1779696843, tool_call_id: 'call_function_h1ugiwxdhlv1_1', tool_name: 'skill_view' },
      { id: 369, role: 'assistant', content: '', timestamp: 1779696843, finish_reason: 'tool_calls', tool_calls: [{ id: 'call_function_dw86cpr0s0cl_1' }], reasoning: '让我执行代码来获取金价数据。' },
      { id: 370, role: 'tool', content: '{"status":"success"}', timestamp: 1779696843, tool_call_id: 'call_function_dw86cpr0s0cl_1', tool_name: 'execute_code' },
      { id: 373, role: 'assistant', content: '根据新浪财经数据，今天(2026年5月25日)的黄金价格如下：', timestamp: 1779696843, finish_reason: 'stop', reasoning: '用户询问今天金价是多少。' },
    ])

    expect(messages.map(msg => msg.id)).toEqual([366, 373])
    expect(messages[1].content).toContain('黄金价格')
  })
})

describe('visibleAssistantContent', () => {
  it('removes closed and streaming thinking blocks from stream text', () => {
    expect(visibleAssistantContent('<think>private</think>final', { streaming: true })).toBe('final')
    expect(visibleAssistantContent('prefix<think>private', { streaming: true })).toBe('prefix')
  })
})
