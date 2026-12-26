import mongoose from 'mongoose';

const appointmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, maxlength: 80 },
    phone: { type: String, required: true },
    pincode: { type: String, required: true },
    type: { type: String, enum: ['eye-test', 'store-visit'], required: true },
    date: { type: Date, required: true },
    status: { type: String, enum: ['requested', 'confirmed', 'cancelled', 'done'], default: 'requested' },
  },
  { timestamps: true }
);

export default mongoose.model('Appointment', appointmentSchema);
