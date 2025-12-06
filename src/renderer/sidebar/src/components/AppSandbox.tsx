/**
 * AppSandbox Component
 *
 * Runs mini-apps in a sandboxed iframe with postMessage bridge.
 * This isolates app DOM and event listeners from React lifecycle.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react'
import { appStorage } from '../lib/appStorage'
import { buildAppHtml } from '../lib/buildAppHtml'
import type { MiniApp } from '../lib/types'
import type { IframeMessage, IframeResponse } from '../lib/iframeBridge'

interface AppSandboxProps {
  app: MiniApp
  onOutput: (output: unknown) => void
  onError: (error: string) => void
  onReady?: () => void
}

export const AppSandbox: React.FC<AppSandboxProps> = ({
  app,
  onOutput,
  onError,
  onReady,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [srcdoc, setSrcdoc] = useState('')

  /**
   * Send a response back to the iframe.
   */
  const sendResponse = useCallback((id: string, value?: unknown, error?: string) => {
    const iframe = iframeRef.current
    if (!iframe?.contentWindow) return

    const response: IframeResponse = { id, value, error }
    iframe.contentWindow.postMessage(response, '*')
  }, [])

  /**
   * Handle messages from the sandboxed iframe.
   */
  const handleMessage = useCallback(
    async (event: MessageEvent) => {
      const iframe = iframeRef.current

      console.log('[AppSandbox] Message received:', event.data?.type, {
        hasIframe: !!iframe,
        sourceMatch: event.source === iframe?.contentWindow,
        eventSource: event.source,
        iframeContentWindow: iframe?.contentWindow,
      })

      // Only handle messages from our iframe
      // Note: With sandboxed iframes using srcdoc, we need to be more lenient
      // because the contentWindow reference might not match during initial load
      if (!iframe) return

      // Skip if this is clearly not from our iframe (e.g., different window)
      // but allow messages where source might be the iframe
      if (event.source && event.source !== iframe.contentWindow && event.source !== window) {
        // Check if this might be our iframe by looking at the message structure
        if (!event.data?.type || typeof event.data.type !== 'string') return
      }

      const data = event.data as IframeMessage

      try {
        switch (data.type) {
          case 'bridge-ready':
            console.log('[AppSandbox] Bridge ready received, calling onReady')
            onReady?.()
            break

          case 'output':
            onOutput(data.value)
            break

          case 'storage-get': {
            const value = await appStorage.getData(app.id, data.key)
            sendResponse(data.id, value)
            break
          }

          case 'storage-set': {
            await appStorage.setData(app.id, data.key, data.value)
            sendResponse(data.id)
            break
          }

          case 'dom-query': {
            const result = await window.sidebarAPI.domBridge.query(data.selector)
            sendResponse(data.id, result)
            break
          }

          case 'dom-query-all': {
            const results = await window.sidebarAPI.domBridge.queryAll(data.selector)
            sendResponse(data.id, results)
            break
          }

          case 'dom-click': {
            await window.sidebarAPI.domBridge.click(data.selector)
            sendResponse(data.id)
            break
          }

          case 'dom-fill': {
            await window.sidebarAPI.domBridge.fill(data.selector, data.value)
            sendResponse(data.id)
            break
          }

          case 'dom-get-attribute': {
            const attr = await window.sidebarAPI.domBridge.getAttribute(
              data.selector,
              data.attribute
            )
            sendResponse(data.id, attr)
            break
          }

          case 'dom-execute': {
            const result = await window.sidebarAPI.domBridge.execute(data.script)
            sendResponse(data.id, result)
            break
          }

          case 'dom-remove': {
            await window.sidebarAPI.domBridge.remove(data.selector)
            sendResponse(data.id)
            break
          }

          case 'dom-hide': {
            await window.sidebarAPI.domBridge.hide(data.selector)
            sendResponse(data.id)
            break
          }

          case 'vision-extract': {
            const result = await window.sidebarAPI.vision.extract(data.schema)
            sendResponse(data.id, result)
            break
          }

          case 'vision-screenshot': {
            const result = await window.sidebarAPI.vision.screenshot()
            sendResponse(data.id, result)
            break
          }

          default: {
            // Handle unknown message types or error messages
            const unknownData = data as { type: string; value?: unknown }
            if (unknownData.type === 'error') {
              onError(String(unknownData.value))
            }
          }
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : 'Unknown error'

        // Send error back to iframe if it was a request with an ID
        if ('id' in data && data.id) {
          sendResponse(data.id, undefined, errorMsg)
        }

        // Also notify the parent component
        console.error('[AppSandbox] Error handling message:', data.type, error)
      }
    },
    [app.id, onOutput, onError, onReady, sendResponse]
  )

  /**
   * Set up message listener when component mounts.
   */
  useEffect(() => {
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [handleMessage])

  /**
   * Generate app HTML when app changes.
   */
  useEffect(() => {
    const html = buildAppHtml(app)
    console.log('[AppSandbox] Setting srcdoc, html length:', html.length)
    console.log('[AppSandbox] HTML preview:', html.substring(0, 500))
    setSrcdoc(html)
  }, [app])

  const handleIframeLoad = useCallback(() => {
    console.log('[AppSandbox] Iframe loaded, contentWindow:', iframeRef.current?.contentWindow)
  }, [])

  return (
    <iframe
      ref={iframeRef}
      srcDoc={srcdoc}
      sandbox="allow-scripts allow-same-origin allow-modals"
      className="w-full h-full border-0"
      title={app.name}
      onLoad={handleIframeLoad}
    />
  )
}
