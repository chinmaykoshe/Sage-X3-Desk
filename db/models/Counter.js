import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

const Counter = mongoose.model('Counter', counterSchema);

const SEQUENCE_TARGET_MAP = {
  employee: { collection: 'users', field: 'employeeId' },
  ticket: { collection: 'tickets', field: 'ticketId' },
  pending_ticket: { collection: 'tickets', field: 'ticketId' },
  task: { collection: 'tasks', field: 'taskId' },
  client: { collection: 'clients', field: 'clientId' },
  project: { collection: 'projects', field: 'projectId' },
  deployment: { collection: 'deployments', field: 'deploymentId' },
  help_ticket: { collection: 'helptickets', field: 'helpTicketId' },
  kb: { collection: 'knowledgebases', field: 'articleId' },
};

/**
 * Generates an atomic sequential formatted ID like TKT-1001.
 * Automatically checks target collection uniqueness so seeded/synced IDs never collide.
 */
export async function getNextSequence(key, prefix, startAt = 1) {
  const target = SEQUENCE_TARGET_MAP[key];
  const maxAttempts = 500;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const doc = await Counter.findOneAndUpdate(
      { _id: key },
      [
        {
          $set: {
            seq: {
              $add: [{ $ifNull: ['$seq', startAt - 1] }, 1],
            },
          },
        },
      ],
      { new: true, upsert: true }
    );
    const padded = String(doc.seq).padStart(startAt >= 1000 ? 4 : 3, '0');
    const candidate = `${prefix}-${padded}`;

    if (!target || !mongoose.connection?.db) {
      return candidate;
    }

    const exists = await mongoose.connection.db
      .collection(target.collection)
      .findOne({ [target.field]: candidate }, { projection: { _id: 1 } });

    if (!exists) {
      return candidate;
    }
  }

  return `${prefix}-${Date.now().toString().slice(-6)}`;
}

export default Counter;
