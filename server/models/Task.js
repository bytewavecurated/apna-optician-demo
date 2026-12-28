import mongoose from 'mongoose';

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, maxlength: 120 },
    details: { type: String, default: '', maxlength: 1000 },
    assignee: { type: String, required: true, lowercase: true, index: true },
    due: { type: Date },
    status: { type: String, enum: ['open', 'in-progress', 'done'], default: 'open' },
  },
  { timestamps: true }
);

export default mongoose.model('Task', taskSchema);
