const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        service: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Service",
            required: true
        },

        name: {
            type: String,
            required: true,
            trim: true
        },

        rating: {
            type: Number,
            required: true,
            min: 1,
            max: 5
        },

        message: {
            type: String,
            required: true,
            trim: true,
            minlength: 5
        }
    },
    {
        timestamps: true
    }
);

// One review per user for each service
reviewSchema.index(
    { user: 1, service: 1 },
    { unique: true }
);

module.exports = mongoose.model("Review", reviewSchema);