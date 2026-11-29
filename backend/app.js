import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';
import apiRoutes from './routes/index.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { uploadRoot } from './middleware/upload.js';
import { connectDB } from '../db/connection.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// CORS must be first — before Helmet — so OPTIONS preflights pass cleanly (supports hosted Vercel frontend + local dev)
const allowedOrigins = process.env.CLIENT_URL
  ? process.env.CLIENT_URL.split(',').map((o) => o.trim()).filter(Boolean)
  : ['http://localhost:5174', 'http://localhost:5173', 'http://127.0.0.1:5174', 'http://127.0.0.1:5173'];

export const corsOptions = {
  origin(origin, callback) {
    if (
      !origin ||
      allowedOrigins.includes(origin) ||
      /^https:\/\/sage-x3-desk(-[a-z0-9-]+)?\.vercel\.app$/i.test(origin) ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
    ) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-requested-with', 'x-gateway-token'],
  optionsSuccessStatus: 200, // Some browsers (Safari) choke on 204
};

// Allow Chrome/Edge Private Network Access preflight when HTTPS Vercel frontend talks to local backend
app.use((req, res, next) => {
  if (req.headers['access-control-request-private-network'] === 'true') {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});

// Handle ALL OPTIONS preflights immediately — before Helmet, rate-limiters, and body-parsers
app.options('*', cors(corsOptions));

app.use(cors(corsOptions));
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Strict rate limiters on sensitive auth endpoints to block brute-force and enumeration attacks
const authBruteForceLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again later.',
  },
});
app.use('/api/auth/login', authBruteForceLimiter);
app.use('/api/auth/forgot-password', authBruteForceLimiter);
app.use('/api/auth/verify-email', authBruteForceLimiter);
app.use('/api/auth/register', authBruteForceLimiter);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/auth', authLimiter);

app.get('/', (req, res) => {
  res.json({ success: true, status: 'ok' });
});
app.use('/uploads', express.static(uploadRoot));

// Ensure MongoDB connection reuse across serverless invocations (allow /api/health to report DB status cleanly)
app.use('/api', async (req, res, next) => {
  if (req.path === '/health') {
    await connectDB().catch(() => {});
    return next();
  }
  try {
    await connectDB();
    return next();
  } catch {
    return res.status(503).json({
      success: false,
      code: 'ALL_SERVERS_DOWN',
      message: 'All database servers are currently down. Please try again later.',
    });
  }
});

app.use('/api', apiRoutes);

// Serve production frontend if built
const clientDist = path.resolve(__dirname, '..', 'frontend', 'dist');
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
