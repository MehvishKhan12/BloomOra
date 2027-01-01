const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema({
    category: {
        type: String,
        required: true,
        enum: ['Venue', 'Catering', 'Art', 'Photography', 'Decoration']
    },

    serviceName: {
        type: String,
        required: true,
        trim: true
    },

    serviceCode: {
        type: String,
        trim: true,
        default: ''
    },

    location: {
        type: String,
        trim: true,
        default: ''
    },

    photo: {
        type: String,
        default: ''
    },

    description: {
        type: String,
        default: ''
    },

    basePrice: {
        type: Number,
        required: true,
        min: 0
    },

    advanceDeposit: {
        type: Number,
        default: 0,
        min: 0
    },

    gst: {
        type: Number,
        default: 0,
        min: 0
    },

    extraUnitRate: {
        type: Number,
        default: 0,
        min: 0
    },

    capacity: {
        type: Number,
        default: 0,
        min: 0
    },

    paymentTerms: {
        type: String,
        default: 'Full payment in advance'
    },

    currency: {
        type: String,
        default: 'INR'
    },

    status: {
        type: String,
        default: 'Active',
        enum: ['Active', 'Inactive']
    }

}, { timestamps: true });

module.exports = mongoose.model('Service', serviceSchema);