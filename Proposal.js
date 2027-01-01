const mongoose = require("mongoose");

const proposalSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        fullName: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true
        },

        phone: {
            type: String,
            required: true,
            trim: true
        },

        eventType: {
            type: String,
            required: true,
            trim: true
        },

        eventDate: {
            type: Date,
            required: true
        },

        guestCount: {
            type: Number,
            required: true,
            min: 1
        },

        location: {
            type: String,
            required: true,
            trim: true
        },

        requiredServices: {
            type: [String],
            required: true,
            validate: {
                validator: function (services) {
                    return services.length > 0;
                },
                message: "Select at least one required service."
            }
        },

        selectedServiceOption: {
            type: String,
            default: ""
        },

        additionalRequirements: {
            type: String,
            default: ""
        },

        status: {
            type: String,
            enum: ["Pending", "Confirmed", "Declined"],
            default: "Pending"
        },

        paymentStatus: {
            type: String,
            enum: ["Pending", "Paid", "Partially Paid"],
            default: "Pending"
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("Proposal", proposalSchema);