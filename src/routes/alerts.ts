import { Router } from 'express';
import { fields, text } from '../middleware/input';
import { createAlert, listAlerts, readRegion } from '../services/alerts';

export const alerts = Router();
const regions = ['city', 'state', 'country'];

alerts.post('/', async (req, res) => {
  const input = fields(req.body, ['title', 'message', ...regions]);
  const alert = await createAlert(text(input.title, 'title', 200), text(input.message, 'message', 2000), readRegion(input));
  res.status(201).json(alert);
});

alerts.get('/', async (req, res) => {
  res.json({ alerts: await listAlerts(readRegion(fields(req.query, regions))) });
});
