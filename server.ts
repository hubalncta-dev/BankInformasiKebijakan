import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { google } from 'googleapis';
import dotenv from 'dotenv';

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Route to check integration status
  app.get('/api/check-integration', (req, res) => {
    const hasEmail = !!process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const hasKey = !!process.env.GOOGLE_PRIVATE_KEY;
    const hasSheetId = !!process.env.GOOGLE_SHEET_ID;

    res.json({
      googleSheets: hasEmail && hasKey && hasSheetId,
      details: {
        email: hasEmail,
        key: hasKey,
        sheetId: hasSheetId
      }
    });
  });

  // API Route for Google Sheets Sync
  app.post('/api/sync-to-sheet', async (req, res) => {
    const { title, description, category, policyDate, fileName, fileUrl, ownerEmail } = req.body;

    try {
      const authEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
      const authKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n');
      const spreadsheetId = process.env.GOOGLE_SHEET_ID;

      if (!authEmail || !authKey || !spreadsheetId) {
        return res.status(400).json({ 
          error: 'Konfigurasi Google Sheets belum lengkap di lingkungan (Environment Variables).',
          missing: { 
            email: !authEmail, 
            key: !authKey, 
            sheetId: !spreadsheetId 
          }
        });
      }

      const auth = new google.auth.JWT({
        email: authEmail,
        key: authKey,
        scopes: ['https://www.googleapis.com/auth/spreadsheets']
      });

      const sheets = google.sheets({ version: 'v4', auth });

      // Append data to the sheet
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: 'Sheet1!A:G', // Adjust if your sheet name is different
        valueInputOption: 'USER_ENTERED',
        requestBody: {
          values: [
            [
              title,
              description,
              category,
              policyDate,
              fileName,
              fileUrl,
              ownerEmail
            ]
          ]
        }
      });

      res.status(200).json({ success: true, message: 'Data berhasil disinkronkan ke Google Sheets' });
    } catch (error: any) {
      console.error('Sheets Sync Error:', error);
      res.status(500).json({ error: 'Gagal sinkronisasi ke Google Sheets', details: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
