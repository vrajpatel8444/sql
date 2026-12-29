import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check the Settings > Secrets panel.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  sql?: string;
}

interface AgentRequestBody {
  message: string;
  action?: 'chat' | 'fix' | 'explain' | 'optimize';
  database?: string;
  schemaSummary?: string;
  currentSql?: string;
  lastError?: string;
  history?: ChatTurn[];
}

const AGENT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    explanation: {
      type: 'string',
      description: 'Clear, helpful response explaining the SQL query, fix, optimization, or concept.',
    },
    sql: {
      type: 'string',
      description: 'Runnable Microsoft SQL Server (T-SQL) query matching the schema. Empty string if no SQL is needed.',
    },
    title: {
      type: 'string',
      description: 'Short 2-5 word title summarizing the query or action.',
    },
    tips: {
      type: 'array',
      items: { type: 'string' },
      description: '1 to 3 concise SQL Server learning tips or notes about the query.',
    },
  },
  required: ['explanation', 'sql', 'title', 'tips'],
} as const;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/ai-agent', async (req, res) => {
    try {
      const body = (req.body || {}) as AgentRequestBody;
      const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
      if (!userMessage) {
        return res.status(400).json({ error: 'Message is required.' });
      }

      const ai = getAiClient();
      const database = body.database || 'PracticeDB';
      const action = body.action || 'chat';
      const schemaSummary = body.schemaSummary || 'No tables available.';
      const currentSql = body.currentSql ? body.currentSql.slice(0, 6000) : '';
      const lastError = body.lastError ? body.lastError.slice(0, 1500) : '';
      const priorHistory = Array.isArray(body.history) ? body.history.slice(-6) : [];

      const systemInstruction = [
        'You are an expert Microsoft SQL Server (T-SQL) AI Agent embedded inside SQL Server Management Studio 22 (browser edition).',
        'Help users learn, write, debug, explain, and optimize T-SQL queries accurately.',
        'Always write SQL compatible with Microsoft SQL Server AND standard SQLite execution rules:',
        '- Prefer standard T-SQL features our browser engine supports natively: SELECT TOP N, OFFSET n ROWS FETCH NEXT m ROWS ONLY, dbo.TableName, ISNULL(), IIF(), LEN(), LEFT(), RIGHT(), CHARINDEX(), SUBSTRING(), REVERSE(), REPLICATE(), GETDATE(), DATEADD(day, n, d), DATEDIFF(day, s, e), YEAR(), MONTH(), DAY(), EOMONTH(), STRING_AGG(col, \', \'), CTEs (WITH ... AS), Window functions (ROW_NUMBER, RANK, DENSE_RANK, LAG, LEAD, SUM() OVER), INNER/LEFT/CROSS JOIN, GROUP BY, HAVING, CASE WHEN, CREATE TABLE with INT IDENTITY(1,1) PRIMARY KEY, DECLARE @var, SET @var, PRINT, BEGIN TRAN / COMMIT / ROLLBACK.',
        '- Avoid SQL Server features not supported in SQLite emulation (such as MERGE, PIVOT/UNPIVOT, CURSOR, XML FOR PATH, or RAISERROR with custom format strings).',
        '- Use exact table and column names from the provided database schema.',
        '- Keep explanations concise, clear, and beginner-friendly.',
        '- When the user asks to generate, fix, or optimize SQL, put ONLY clean executable T-SQL in the `sql` field (no markdown code fences inside `sql`).',
        '- When the user asks a conceptual question or asks to explain their existing query without modifying it, leave `sql` empty or include a small runnable example if helpful.',
      ].join('\n');

      const contextLines: string[] = [
        `Active Database: ${database}`,
        `Database Schema:\n${schemaSummary}`,
      ];
      if (currentSql) {
        contextLines.push(`Current Editor SQL:\n${currentSql}`);
      }
      if (lastError) {
        contextLines.push(`Latest Error Message:\n${lastError}`);
      }

      const conversationText = priorHistory
        .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.text}${t.sql ? `\nSQL:\n${t.sql}` : ''}`)
        .join('\n\n');

      const actionDirective =
        action === 'fix'
          ? 'Task: Fix the error in the Current Editor SQL and return the corrected runnable T-SQL.'
          : action === 'explain'
          ? 'Task: Explain how the Current Editor SQL works step by step in plain English.'
          : action === 'optimize'
          ? 'Task: Optimize the Current Editor SQL for readability and query performance, and explain what improved.'
          : 'Task: Answer the user request accurately using the active database schema.';

      const fullPrompt = [
        contextLines.join('\n\n'),
        conversationText ? `Recent Conversation:\n${conversationText}` : '',
        actionDirective,
        `User Request: ${userMessage}`,
      ]
        .filter(Boolean)
        .join('\n\n---\n\n');

      const callGemini = async (modelName: string) => {
        return ai.interactions.create({
          model: modelName,
          input: fullPrompt,
          system_instruction: systemInstruction,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AGENT_RESPONSE_SCHEMA as any,
          },
        });
      };

      let interaction;
      try {
        interaction = await callGemini('gemini-3.5-flash-lite');
      } catch (firstErr: any) {
        const msg = String(firstErr?.message || '');
        if (/403|401|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
          throw firstErr;
        }
        interaction = await callGemini('gemini-helium');
      }

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'The AI agent returned an empty response.' });
      }

      const cleanedJson = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      let parsed: { explanation: string; sql: string; title: string; tips: string[] };
      try {
        parsed = JSON.parse(cleanedJson);
      } catch {
        // Attempt to extract inline SQL code block if model returned plain text
        const sqlBlock = rawText.match(/```sql\s*([\s\S]*?)```/i);
        parsed = {
          explanation: rawText.replace(/```sql\s*[\s\S]*?```/i, '').trim() || rawText,
          sql: sqlBlock ? sqlBlock[1].trim() : '',
          title: 'AI Response',
          tips: [],
        };
      }

      return res.json({
        explanation: String(parsed.explanation || ''),
        sql: String(parsed.sql || '').replace(/^```(?:sql)?\s*/i, '').replace(/```\s*$/g, '').trim(),
        title: String(parsed.title || 'AI Query'),
        tips: Array.isArray(parsed.tips) ? parsed.tips.map(String).slice(0, 3) : [],
      });
    } catch (err: any) {
      const msg = String(err?.message || err || 'Unknown AI error');
      const status = /RESOURCE_EXHAUSTED|429/i.test(msg)
        ? 429
        : /API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(msg)
        ? 403
        : 500;
      return res.status(status).json({ error: msg });
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SSMS 22 server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
