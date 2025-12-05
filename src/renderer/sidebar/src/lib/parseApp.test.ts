import { describe, it, expect } from 'vitest'
import { parseAppFromMessage, hasAppBlock, hasIncompleteAppBlock, stripAppBlock } from './parseApp'

describe('parseAppFromMessage', () => {
  it('should parse a valid app block', () => {
    const content = `Here's your app:

\`\`\`app
{
  "name": "Title Extractor",
  "description": "Extracts titles from page",
  "script": "const items = await domBridge.queryAll('.title'); return items.map(i => i.text);",
  "ui": "<h3>Titles:</h3>"
}
\`\`\`

Done!`

    const app = parseAppFromMessage(content)

    expect(app).not.toBeNull()
    expect(app?.name).toBe('Title Extractor')
    expect(app?.description).toBe('Extracts titles from page')
    expect(app?.script).toContain('domBridge.queryAll')
    expect(app?.ui).toBe('<h3>Titles:</h3>')
    expect(app?.id).toMatch(/^app-\d+-\w+$/)
  })

  it('should return null for content without app block', () => {
    const content = 'Just a regular message without any code blocks'
    expect(parseAppFromMessage(content)).toBeNull()
  })

  it('should return null for incomplete JSON', () => {
    const content = `\`\`\`app
{
  "name": "Broken App",
  "script": "missing closing brace"
\`\`\``
    expect(parseAppFromMessage(content)).toBeNull()
  })

  it('should return null if required fields are missing', () => {
    const content = `\`\`\`app
{
  "description": "No name or script"
}
\`\`\``
    expect(parseAppFromMessage(content)).toBeNull()
  })

  it('should handle app blocks with just name and script (minimal)', () => {
    const content = `\`\`\`app
{
  "name": "Minimal App",
  "script": "return 'hello'"
}
\`\`\``

    const app = parseAppFromMessage(content)

    expect(app).not.toBeNull()
    expect(app?.name).toBe('Minimal App')
    expect(app?.description).toBe('')
    expect(app?.ui).toBe('')
  })

  it('should parse app with optional styles field', () => {
    const content = `\`\`\`app
{
  "name": "Styled App",
  "script": "return 'hello'",
  "ui": "<div class='custom'>Hi</div>",
  "styles": ".custom { color: red; }"
}
\`\`\``

    const app = parseAppFromMessage(content)

    expect(app).not.toBeNull()
    expect(app?.styles).toBe('.custom { color: red; }')
  })
})

describe('hasAppBlock', () => {
  it('should return true for complete app block', () => {
    const content = `\`\`\`app
{"name": "Test", "script": "return 1"}
\`\`\``
    expect(hasAppBlock(content)).toBe(true)
  })

  it('should return false for no app block', () => {
    expect(hasAppBlock('Regular text')).toBe(false)
  })

  it('should return false for other code blocks', () => {
    const content = `\`\`\`javascript
console.log('hello')
\`\`\``
    expect(hasAppBlock(content)).toBe(false)
  })
})

describe('hasIncompleteAppBlock', () => {
  it('should return true for streaming app block', () => {
    const content = `Creating app...\n\`\`\`app\n{"name": "Test"`
    expect(hasIncompleteAppBlock(content)).toBe(true)
  })

  it('should return false for complete app block', () => {
    const content = `\`\`\`app
{"name": "Test", "script": "return 1"}
\`\`\``
    expect(hasIncompleteAppBlock(content)).toBe(false)
  })

  it('should return false for no app block', () => {
    expect(hasIncompleteAppBlock('Regular text')).toBe(false)
  })
})

describe('stripAppBlock', () => {
  it('should remove app block from content', () => {
    const content = `Here's your app:

\`\`\`app
{"name": "Test", "script": "return 1"}
\`\`\`

All done!`

    expect(stripAppBlock(content)).toBe("Here's your app:\n\n\n\nAll done!")
  })

  it('should return original content if no app block', () => {
    const content = 'Just text'
    expect(stripAppBlock(content)).toBe('Just text')
  })
})
