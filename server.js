const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3080;

// Enable CORS and JSON parsing
app.use(cors());
app.use(express.json());

// Serve static frontend files from 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// Ensure uploads directory exists
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Configure Multer storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    // Generate a unique safe filename
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const sanitizedOriginal = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
    cb(null, uniqueSuffix + '-' + sanitizedOriginal);
  }
});

// Configure Multer limits and filters
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10 MB limit
  },
  fileFilter: (req, file, cb) => {
    // List of widely used and safe types
    const allowedExtensions = /jpeg|jpg|png|gif|svg|webp|pdf|txt|csv|doc|docx|xls|xlsx|zip|rar|mp3|mp4/;
    const extname = allowedExtensions.test(path.extname(file.originalname).toLowerCase());
    
    // Some basic mime types validation
    const allowedMimeTypes = [
      'image/jpeg', 'image/png', 'image/gif', 'image/svg+xml', 'image/webp',
      'application/pdf', 'text/plain', 'text/csv',
      'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip', 'application/x-zip-compressed', 'application/octet-stream',
      'audio/mpeg', 'video/mp4'
    ];
    const mimetype = allowedMimeTypes.includes(file.mimetype) || extname;

    if (extname && mimetype) {
      return cb(null, true);
    } else {
      return cb(new Error('Invalid file type! Unsupported format.'));
    }
  }
});

// Helper for formatting file size
function formatBytes(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// 1. Upload API
app.post('/api/upload', (req, res) => {
  const uploadSingle = upload.single('file');

  uploadSingle(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      // Multer specific errors (e.g. file size exceeded)
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File size too large. Max limit is 10MB.' });
      }
      return res.status(400).json({ error: err.message });
    } else if (err) {
      // Custom filter or general errors
      return res.status(400).json({ error: err.message });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    // Success response
    res.status(200).json({
      message: 'File uploaded successfully!',
      file: {
        name: req.file.filename,
        originalName: req.file.originalname,
        size: formatBytes(req.file.size),
        rawSize: req.file.size,
        mimeType: req.file.mimetype,
        downloadUrl: `/api/files/${req.file.filename}`
      }
    });
  });
});

// 2. List Files API
app.get('/api/files', (req, res) => {
  fs.readdir(UPLOADS_DIR, (err, files) => {
    if (err) {
      return res.status(500).json({ error: 'Unable to read uploads directory.' });
    }

    // Filter out .gitkeep and resolve metadata
    const fileList = files
      .filter(filename => filename !== '.gitkeep')
      .map(filename => {
        const filePath = path.join(UPLOADS_DIR, filename);
        try {
          const stats = fs.statSync(filePath);
          // Extract original filename from custom formatting: timestamp-random-original
          const originalName = filename.replace(/^\d+-\d+-/, '');
          
          return {
            name: filename,
            originalName: originalName,
            size: formatBytes(stats.size),
            rawSize: stats.size,
            uploadedAt: stats.birthtime,
            downloadUrl: `/api/files/${filename}`
          };
        } catch (e) {
          return null;
        }
      })
      .filter(file => file !== null)
      // Sort: newest first
      .sort((a, b) => b.uploadedAt - a.uploadedAt);

    res.status(200).json(fileList);
  });
});

// 3. Download/Serve File API
app.get('/api/files/:filename', (req, res) => {
  const filename = req.params.filename;
  // Security check: prevent directory traversal
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const filePath = path.join(UPLOADS_DIR, filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found.' });
  }

  // Force file download with original filename
  const originalName = filename.replace(/^\d+-\d+-/, '');
  res.download(filePath, originalName, (err) => {
    if (err && !res.headersSent) {
      res.status(500).json({ error: 'Error downloading file.' });
    }
  });
});

// 4. Delete File API
app.delete('/api/files/:filename', (req, res) => {
  const filename = req.params.filename;
  // Security check
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const filePath = path.join(UPLOADS_DIR, filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found.' });
  }

  fs.unlink(filePath, (err) => {
    if (err) {
      return res.status(500).json({ error: 'Could not delete the file.' });
    }
    res.status(200).json({ message: 'File deleted successfully!' });
  });
});

// Fallback to serve index.html for undefined frontend routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start application
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
