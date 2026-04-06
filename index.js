import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execAsync = promisify(exec);

const app = express();
const upload = multer({ dest: '/tmp/' });

app.use(cors());
app.use(express.json());

const CONVERSION_API_KEY = process.env.CONVERSION_API_KEY;
const PORT = process.env.PORT || 3001;

const authenticateRequest = (req, res, next) => {
  const authHeader = req.headers.authorization;
  
  if (!CONVERSION_API_KEY) {
    console.warn('WARNING: No CONVERSION_API_KEY set in environment');
    return next();
  }
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid authorization header' });
  }
  
  const providedKey = authHeader.substring(7);
  if (providedKey !== CONVERSION_API_KEY) {
    return res.status(401).json({ error: 'Unauthorized: Invalid API key' });
  }
  
  next();
};

app.use(authenticateRequest);

app.post('/convert', upload.single('file'), async (req, res) => {
  const tempDir = path.join(__dirname, 'converted');
  
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }

  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    if (req.file.mimetype !== 'application/pdf') {
      return res.status(400).json({ error: 'Only PDF files are supported' });
    }

    const inputPath = req.file.path;
    const uniqueId = uuidv4();
    const fileName = req.file.originalname.replace('.pdf', '');
    const outputFileName = `${fileName}_${uniqueId}.docx`;
    const outputDir = tempDir;

    console.log(`Converting ${inputPath} to DOCX...`);

    const cmd = `soffice --headless --convert-to docx --outdir "${outputDir}" "${inputPath}"`;
    const { stderr } = await execAsync(cmd);

    if (stderr && !stderr.includes('javaldx')) {
      console.error('LibreOffice stderr:', stderr);
    }

    const convertedPath = path.join(outputDir, `${fileName}.docx`);
    
    if (!fs.existsSync(convertedPath)) {
      throw new Error('Conversion failed - output file not found');
    }

    const fileContent = fs.readFileSync(convertedPath);
    const base64 = fileContent.toString('base64');

    fs.unlinkSync(convertedPath);
    fs.unlinkSync(inputPath);

    res.json({
      success: true,
      fileName: fileName,
      fileContent: base64,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
  } catch (error) {
    console.error('Conversion error:', error);
    
    if (req.file && req.file.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({ error: 'Failed to convert PDF to DOCX' });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`Conversion server running on port ${PORT}`);
  if (!CONVERSION_API_KEY) {
    console.warn('WARNING: CONVERSION_API_KEY not set - server is unprotected!');
  }
});
