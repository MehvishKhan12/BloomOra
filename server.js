const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

require('dotenv').config();

const User = require('./models/User');
const Service = require('./models/Service');
const Proposal = require('./models/Proposal');
const Feedback = require('./models/Feedback');
const Review = require('./models/Review');

const app = express();

// =====================================
// MIDDLEWARE
// =====================================

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const uploadDirectory = path.join(__dirname, 'uploads', 'services');

fs.mkdirSync(uploadDirectory, { recursive: true });

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// =====================================
// CHECK ENVIRONMENT VARIABLES
// =====================================

if (
    !process.env.MONGO_URI ||
    !process.env.ADMIN_EMAIL ||
    !process.env.ADMIN_PASSWORD_HASH ||
    !process.env.JWT_SECRET
) {
    console.error('Missing required environment variables in .env');
    process.exit(1);
}

// =====================================
// CONNECT TO MONGODB
// =====================================

mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('MongoDB Connected Successfully'))
    .catch(error => console.log('MongoDB Connection Error:', error));

// =====================================
// TEST ROUTE
// =====================================

app.get('/', (req, res) => {
    res.send('Bloomora Backend is Running!');
});

// =====================================
// USER SIGNUP API
// =====================================

app.post('/api/auth/signup', async (req, res) => {
    try {
        const { name, email, phone, password } = req.body;

        if (!name || !email || !phone || !password) {
            return res.status(400).json({
                message: 'Please fill in all required fields.'
            });
        }

        const cleanEmail = email.trim().toLowerCase();
        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailPattern.test(cleanEmail)) {
            return res.status(400).json({
                message: 'Please enter a valid email address.'
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                message: 'Password must contain at least 6 characters.'
            });
        }

        const existingUser = await User.findOne({
            email: cleanEmail
        });

        if (existingUser) {
            return res.status(409).json({
                message: 'This email already has an account. Please log in instead.'
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = new User({
            name: name.trim(),
            email: cleanEmail,
            phone: phone.trim(),
            password: hashedPassword
        });

        await newUser.save();

        const token = jwt.sign(
            {
                userId: newUser._id.toString(),
                role: 'user'
            },
            process.env.JWT_SECRET,
            {
                expiresIn: '7d',
                issuer: 'Bloomora'
            }
        );

        res.status(201).json({
            message: 'Account created successfully!',
            token,
            user: {
                id: newUser._id,
                name: newUser.name,
                email: newUser.email,
                phone: newUser.phone
            }
        });

    } catch (error) {
        console.log('Signup Error:', error);

        if (error.code === 11000) {
            return res.status(409).json({
                message: 'This email is already registered.'
            });
        }

        res.status(500).json({
            message: 'Server error. Please try again.'
        });
    }
});

// =====================================
// USER LOGIN API
// =====================================

app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                message: 'Please enter your email and password.'
            });
        }

        const user = await User.findOne({
            email: email.trim().toLowerCase()
        });

        if (!user) {
            return res.status(401).json({
                message: 'Invalid email or password.'
            });
        }

        const passwordCorrect = await bcrypt.compare(
            password,
            user.password
        );

        if (!passwordCorrect) {
            return res.status(401).json({
                message: 'Invalid email or password.'
            });
        }

        const token = jwt.sign(
            {
                userId: user._id.toString(),
                role: 'user'
            },
            process.env.JWT_SECRET,
            {
                expiresIn: '7d',
                issuer: 'Bloomora'
            }
        );

        res.status(200).json({
            message: 'Login successful!',
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                phone: user.phone
            }
        });

    } catch (error) {
        console.log('User Login Error:', error);

        res.status(500).json({
            message: 'Server error during login.'
        });
    }
});

// =====================================
// USER AUTHENTICATION MIDDLEWARE
// =====================================

const verifyUser = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                message: 'Please log in to continue.'
            });
        }

        const token = authHeader.split(' ')[1];

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET,
            {
                issuer: 'Bloomora'
            }
        );

        if (decoded.role !== 'user' || !decoded.userId) {
            return res.status(403).json({
                message: 'User access denied.'
            });
        }

        const user = await User.findById(decoded.userId);

        if (!user) {
            return res.status(401).json({
                message: 'User account not found.'
            });
        }

        req.user = user;
        next();

    } catch (error) {
        return res.status(401).json({
            message: 'Invalid or expired user session. Please log in again.'
        });
    }
};

// =====================================
// SERVICE REVIEW HELPERS
// =====================================

const normalizeServiceName = value =>
    String(value || '').trim().toLowerCase();

const findConfirmedServiceBooking = async (userId, service) => {
    const confirmedProposals = await Proposal.find({
        user: userId,
        status: 'Confirmed',
        requiredServices: service.category
    }).select('selectedServiceOption');

    // A review is allowed only when the proposal names this exact service.
    return confirmedProposals.find(proposal =>
        normalizeServiceName(proposal.selectedServiceOption) ===
        normalizeServiceName(service.serviceName)
    ) || null;
};

// =====================================
// SUBMIT FEEDBACK - USER
// =====================================

app.post('/api/feedback', verifyUser, async (req, res) => {
    try {
        const { rating, message } = req.body;

        if (rating === undefined || rating === null || message === undefined) {
            return res.status(400).json({
                message: 'Please provide a rating and feedback message.'
            });
        }

        const ratingNumber = Number(rating);

        if (
            !Number.isInteger(ratingNumber) ||
            ratingNumber < 1 ||
            ratingNumber > 5
        ) {
            return res.status(400).json({
                message: 'Rating must be between 1 and 5.'
            });
        }

        if (
            typeof message !== 'string' ||
            message.trim().length < 6
        ) {
            return res.status(400).json({
                message: 'Feedback must contain at least 6 characters.'
            });
        }

        const feedback = new Feedback({
            user: req.user._id,
            name: req.user.name,
            email: req.user.email,
            rating: ratingNumber,
            message: message.trim()
        });

        await feedback.save();

        res.status(201).json({
            message: 'Thank you! Your feedback has been submitted successfully.',
            feedback
        });

    } catch (error) {
        console.log('Submit Feedback Error:', error);

        res.status(500).json({
            message: 'Unable to submit feedback. Please try again.'
        });
    }
});

// =====================================
// GET REVIEWS FOR ONE SERVICE - PUBLIC
// =====================================

app.get('/api/reviews/:serviceId', async (req, res) => {
    try {
        const { serviceId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(serviceId)) {
            return res.status(400).json({
                message: 'Invalid service ID.'
            });
        }

        const service = await Service.findById(serviceId).select('serviceName category');

        if (!service) {
            return res.status(404).json({
                message: 'Service not found.'
            });
        }

        const reviews = await Review.find({ service: serviceId })
            .sort({ createdAt: -1 });

        const totalRating = reviews.reduce((sum, review) => sum + review.rating, 0);
        const averageRating = reviews.length
            ? Number((totalRating / reviews.length).toFixed(1))
            : 0;

        res.status(200).json({
            service: {
                id: service._id,
                serviceName: service.serviceName,
                category: service.category
            },
            count: reviews.length,
            averageRating,
            reviews
        });

    } catch (error) {
        console.log('Fetch Service Reviews Error:', error);

        res.status(500).json({
            message: 'Unable to fetch service reviews.'
        });
    }
});

// =====================================
// CHECK REVIEW ELIGIBILITY - USER
// =====================================

app.get('/api/reviews/:serviceId/eligibility', verifyUser, async (req, res) => {
    try {
        const { serviceId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(serviceId)) {
            return res.status(400).json({
                message: 'Invalid service ID.'
            });
        }

        const service = await Service.findById(serviceId).select('serviceName category');

        if (!service) {
            return res.status(404).json({
                message: 'Service not found.'
            });
        }

        const existingReview = await Review.findOne({
            user: req.user._id,
            service: serviceId
        });

        if (existingReview) {
            return res.status(200).json({
                canReview: false,
                alreadyReviewed: true,
                message: 'You have already reviewed this service.'
            });
        }

        const confirmedProposal = await findConfirmedServiceBooking(req.user._id, service);

        res.status(200).json({
            canReview: Boolean(confirmedProposal),
            alreadyReviewed: false,
            message: confirmedProposal
                ? 'You can review this confirmed service.'
                : 'Only customers with a confirmed booking for this exact service can submit a review.'
        });

    } catch (error) {
        console.log('Check Review Eligibility Error:', error);

        res.status(500).json({
            message: 'Unable to check review eligibility.'
        });
    }
});

// =====================================
// SUBMIT SERVICE REVIEW - VERIFIED USER
// =====================================

app.post('/api/reviews', verifyUser, async (req, res) => {
    try {
        const { serviceId, rating, message } = req.body;

        if (!serviceId || rating === undefined || message === undefined) {
            return res.status(400).json({
                message: 'Please provide the service, rating and review message.'
            });
        }

        if (!mongoose.Types.ObjectId.isValid(serviceId)) {
            return res.status(400).json({
                message: 'Invalid service ID.'
            });
        }

        const ratingNumber = Number(rating);

        if (!Number.isInteger(ratingNumber) || ratingNumber < 1 || ratingNumber > 5) {
            return res.status(400).json({
                message: 'Rating must be between 1 and 5.'
            });
        }

        if (typeof message !== 'string' || message.trim().length < 5) {
            return res.status(400).json({
                message: 'Review must contain at least 5 characters.'
            });
        }

        const service = await Service.findById(serviceId).select('serviceName category');

        if (!service) {
            return res.status(404).json({
                message: 'Service not found.'
            });
        }

        const confirmedProposal = await findConfirmedServiceBooking(req.user._id, service);

        if (!confirmedProposal) {
            return res.status(403).json({
                message: 'Only customers with a confirmed booking for this exact service can submit a review.'
            });
        }

        const existingReview = await Review.findOne({
            user: req.user._id,
            service: serviceId
        });

        if (existingReview) {
            return res.status(409).json({
                message: 'You have already submitted a review for this service.'
            });
        }

        const review = new Review({
            user: req.user._id,
            service: service._id,
            name: req.user.name,
            rating: ratingNumber,
            message: message.trim()
        });

        await review.save();

        res.status(201).json({
            message: 'Your service review has been submitted successfully.',
            review
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: 'You have already submitted a review for this service.'
            });
        }

        console.log('Submit Service Review Error:', error);

        res.status(500).json({
            message: 'Unable to submit your service review. Please try again.'
        });
    }
});

// =====================================
// ADMIN LOGIN API
// =====================================

app.post('/api/admin/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                message: 'Please enter your admin ID and password.'
            });
        }

        const adminEmail = process.env.ADMIN_EMAIL.trim().toLowerCase();

        if (email.trim().toLowerCase() !== adminEmail) {
            return res.status(401).json({
                message: 'Invalid admin ID or password.'
            });
        }

        const isPasswordCorrect = await bcrypt.compare(
            password,
            process.env.ADMIN_PASSWORD_HASH
        );

        if (!isPasswordCorrect) {
            return res.status(401).json({
                message: 'Invalid admin ID or password.'
            });
        }

        const token = jwt.sign(
            {
                email: adminEmail,
                role: 'admin'
            },
            process.env.JWT_SECRET,
            {
                expiresIn: '1d',
                issuer: 'Bloomora'
            }
        );

        res.status(200).json({
            message: 'Admin login successful!',
            token,
            admin: {
                email: adminEmail,
                role: 'admin'
            }
        });

    } catch (error) {
        console.log('Admin Login Error:', error);

        res.status(500).json({
            message: 'Server error during admin login.'
        });
    }
});

// =====================================
// ADMIN AUTHENTICATION MIDDLEWARE
// =====================================

const verifyAdmin = (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                message: 'Admin authentication required.'
            });
        }

        const token = authHeader.split(' ')[1];

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET,
            {
                issuer: 'Bloomora'
            }
        );

        if (
            decoded.role !== 'admin' ||
            decoded.email !== process.env.ADMIN_EMAIL.trim().toLowerCase()
        ) {
            return res.status(403).json({
                message: 'Admin access denied.'
            });
        }

        req.admin = decoded;
        next();

    } catch (error) {
        return res.status(401).json({
            message: 'Invalid or expired admin session. Please log in again.'
        });
    }
};

// =====================================
// CHECK ADMIN AUTHENTICATION
// =====================================

app.get('/api/admin/verify', verifyAdmin, (req, res) => {
    res.status(200).json({
        message: 'Admin authentication verified.',
        admin: {
            email: req.admin.email,
            role: req.admin.role
        }
    });
});

// =====================================
// GET ALL REGISTERED USERS - ADMIN
// =====================================

app.get('/api/admin/users', verifyAdmin, async (req, res) => {
    try {
        const users = await User.find()
            .select('-password')
            .sort({ createdAt: -1 });

        res.status(200).json({
            count: users.length,
            users
        });

    } catch (error) {
        console.log('Fetch Users Error:', error);

        res.status(500).json({
            message: 'Unable to fetch registered users.'
        });
    }
});

// =====================================
// GET ALL CUSTOMER FEEDBACK - ADMIN
// =====================================

app.get('/api/admin/feedback', verifyAdmin, async (req, res) => {
    try {
        const feedback = await Feedback.find()
            .populate('user', 'name email phone')
            .sort({ createdAt: -1 });

        res.status(200).json({
            count: feedback.length,
            feedback
        });

    } catch (error) {
        console.log('Fetch Feedback Error:', error);

        res.status(500).json({
            message: 'Unable to fetch customer feedback.'
        });
    }
});

// =====================================
// GET ALL SERVICE REVIEWS - ADMIN
// =====================================

app.get('/api/admin/reviews', verifyAdmin, async (req, res) => {
    try {
        const reviews = await Review.find()
            .populate('user', 'name email phone')
            .populate('service', 'serviceName category')
            .sort({ createdAt: -1 });

        res.status(200).json({
            count: reviews.length,
            reviews
        });

    } catch (error) {
        console.log('Fetch Service Reviews for Admin Error:', error);

        res.status(500).json({
            message: 'Unable to fetch service reviews.'
        });
    }
});

// =====================================
// DELETE SERVICE REVIEW - ADMIN
// =====================================

app.delete('/api/admin/reviews/:id', verifyAdmin, async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                message: 'Invalid review ID.'
            });
        }

        const review = await Review.findByIdAndDelete(req.params.id);

        if (!review) {
            return res.status(404).json({
                message: 'Review not found.'
            });
        }

        res.status(200).json({
            message: 'Service review deleted successfully.'
        });

    } catch (error) {
        console.log('Delete Service Review Error:', error);

        res.status(500).json({
            message: 'Unable to delete service review.'
        });
    }
});

// =====================================
// SUBMIT PROPOSAL - USER
// =====================================

app.post('/api/proposals', verifyUser, async (req, res) => {
    try {
        const {
            eventType,
            eventDate,
            guestCount,
            location,
            requiredServices,
            selectedServiceOption,
            additionalRequirements
        } = req.body;

        if (
            !eventType ||
            !eventDate ||
            !guestCount ||
            !location ||
            !Array.isArray(requiredServices) ||
            requiredServices.length === 0
        ) {
            return res.status(400).json({
                message: 'Please complete all required fields and select at least one service.'
            });
        }

        const validServices = [
            'venue',
            'catering',
            'decoration',
            'art',
            'photography'
        ];

        const normalizedServices = requiredServices.map(
            service => String(service).trim().toLowerCase()
        );

        const invalidServices = normalizedServices.some(
            service => !validServices.includes(service)
        );

        if (invalidServices) {
            return res.status(400).json({
                message: 'One or more selected service categories are invalid.'
            });
        }

        const parsedDate = new Date(eventDate);
        const guests = Number(guestCount);

        if (Number.isNaN(parsedDate.getTime())) {
            return res.status(400).json({
                message: 'Please enter a valid event date.'
            });
        }

        if (!Number.isInteger(guests) || guests < 1) {
            return res.status(400).json({
                message: 'Guest count must be a valid number greater than zero.'
            });
        }

        const serviceNames = {
            venue: 'Venue',
            catering: 'Catering',
            decoration: 'Decoration',
            art: 'Art',
            photography: 'Photography'
        };

        const proposal = new Proposal({
            user: req.user._id,
            fullName: req.user.name,
            email: req.user.email,
            phone: req.user.phone,
            eventType: eventType.trim(),
            eventDate: parsedDate,
            guestCount: guests,
            location: location.trim(),
            requiredServices: normalizedServices.map(
                service => serviceNames[service]
            ),
            selectedServiceOption: selectedServiceOption || '',
            additionalRequirements: additionalRequirements || ''
        });

        await proposal.save();

        res.status(201).json({
            message: 'Your proposal has been submitted successfully!',
            proposal
        });

    } catch (error) {
        console.log('Submit Proposal Error:', error);

        res.status(500).json({
            message: 'Unable to submit your proposal. Please try again.'
        });
    }
});

// =====================================
// GET MY PROPOSALS - USER
// =====================================

app.get('/api/proposals/my', verifyUser, async (req, res) => {
    try {
        const proposals = await Proposal.find({
            user: req.user._id
        }).sort({ createdAt: -1 });

        res.status(200).json({
            count: proposals.length,
            proposals
        });

    } catch (error) {
        console.log('Fetch User Proposals Error:', error);

        res.status(500).json({
            message: 'Unable to fetch your proposals.'
        });
    }
});

// =====================================
// GET ALL BOOKING REQUESTS - ADMIN
// =====================================

app.get('/api/admin/proposals', verifyAdmin, async (req, res) => {
    try {
        const proposals = await Proposal.find()
            .populate('user', 'name email phone')
            .sort({ createdAt: -1 });

        res.status(200).json({
            count: proposals.length,
            proposals
        });

    } catch (error) {
        console.log('Fetch Proposals Error:', error);

        res.status(500).json({
            message: 'Unable to fetch booking requests.'
        });
    }
});

// =====================================
// UPDATE BOOKING STATUS - ADMIN
// =====================================

app.patch('/api/admin/proposals/:id/status', verifyAdmin, async (req, res) => {
    try {
        const { status } = req.body;

        const allowedStatuses = [
            'Pending',
            'Confirmed',
            'Declined'
        ];

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                message: 'Invalid booking status.'
            });
        }

        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                message: 'Invalid proposal ID.'
            });
        }

        const proposal = await Proposal.findByIdAndUpdate(
            req.params.id,
            { status },
            { new: true, runValidators: true }
        );

        if (!proposal) {
            return res.status(404).json({
                message: 'Booking request not found.'
            });
        }

        res.status(200).json({
            message: `Booking request ${status.toLowerCase()} successfully.`,
            proposal
        });

    } catch (error) {
        console.log('Update Booking Status Error:', error);

        res.status(500).json({
            message: 'Unable to update booking status.'
        });
    }
});

// =====================================
// GET PAYMENT RECORDS - ADMIN
// =====================================

app.get('/api/admin/payments', verifyAdmin, async (req, res) => {
    try {
        const payments = await Proposal.find()
            .select('fullName email eventType eventDate status paymentStatus createdAt')
            .sort({ createdAt: -1 });

        res.status(200).json({
            count: payments.length,
            payments
        });

    } catch (error) {
        console.log('Fetch Payment Records Error:', error);

        res.status(500).json({
            message: 'Unable to fetch payment records.'
        });
    }
});

// =====================================
// UPDATE PAYMENT STATUS - ADMIN
// =====================================

app.patch('/api/admin/proposals/:id/payment', verifyAdmin, async (req, res) => {
    try {
        const { paymentStatus } = req.body;

        const allowedStatuses = [
            'Pending',
            'Paid',
            'Partially Paid'
        ];

        if (!allowedStatuses.includes(paymentStatus)) {
            return res.status(400).json({
                message: 'Invalid payment status.'
            });
        }

        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                message: 'Invalid proposal ID.'
            });
        }

        const proposal = await Proposal.findByIdAndUpdate(
            req.params.id,
            { paymentStatus },
            { new: true, runValidators: true }
        );

        if (!proposal) {
            return res.status(404).json({
                message: 'Booking request not found.'
            });
        }

        res.status(200).json({
            message: 'Payment status updated successfully.',
            proposal
        });

    } catch (error) {
        console.log('Update Payment Status Error:', error);

        res.status(500).json({
            message: 'Unable to update payment status.'
        });
    }
});

// =====================================
// SERVICE PHOTO UPLOAD CONFIGURATION
// =====================================

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDirectory);
    },

    filename: (req, file, cb) => {
        const extension = path.extname(file.originalname).toLowerCase();
        const uniqueName = crypto.randomBytes(16).toString('hex');

        cb(null, uniqueName + extension);
    }
});

const upload = multer({
    storage,

    limits: {
        fileSize: 2 * 1024 * 1024
    },

    fileFilter: (req, file, cb) => {
        const allowedTypes = [
            'image/jpeg',
            'image/png',
            'image/webp'
        ];

        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Only JPG, PNG and WEBP images are allowed.'));
        }
    }
});

// =====================================
// ADD NEW SERVICE
// =====================================

app.post(
    '/api/admin/services',
    verifyAdmin,
    upload.single('servicePhoto'),
    async (req, res) => {
        try {
            const {
                category,
                serviceName,
                serviceCode,
                location,
                description,
                basePrice,
                advanceDeposit,
                gst,
                extraUnitRate,
                capacity,
                paymentTerms
            } = req.body;

            if (!category || !serviceName || basePrice === undefined || basePrice === '') {
                if (req.file && fs.existsSync(req.file.path)) {
                    fs.unlinkSync(req.file.path);
                }

                return res.status(400).json({
                    message: 'Category, service name and base price are required.'
                });
            }

            const validCategories = [
                'Venue',
                'Catering',
                'Art',
                'Photography',
                'Decoration'
            ];

            if (!validCategories.includes(category)) {
                if (req.file && fs.existsSync(req.file.path)) {
                    fs.unlinkSync(req.file.path);
                }

                return res.status(400).json({
                    message: 'Invalid service category.'
                });
            }

            const numericFields = {
                basePrice: Number(basePrice),
                advanceDeposit: Number(advanceDeposit || 0),
                gst: Number(gst || 0),
                extraUnitRate: Number(extraUnitRate || 0),
                capacity: Number(capacity || 0)
            };

            const invalidNumber = Object.values(numericFields).some(
                value => !Number.isFinite(value) || value < 0
            );

            if (invalidNumber) {
                if (req.file && fs.existsSync(req.file.path)) {
                    fs.unlinkSync(req.file.path);
                }

                return res.status(400).json({
                    message: 'Please enter valid non-negative pricing and capacity values.'
                });
            }

            const photoPath = req.file
                ? `/uploads/services/${req.file.filename}`
                : '';

            const newService = new Service({
                category,
                serviceName: serviceName.trim(),
                serviceCode: serviceCode || '',
                location: location || '',
                description: description || '',
                basePrice: numericFields.basePrice,
                advanceDeposit: numericFields.advanceDeposit,
                gst: numericFields.gst,
                extraUnitRate: numericFields.extraUnitRate,
                capacity: numericFields.capacity,
                paymentTerms: paymentTerms || 'Full payment in advance',
                photo: photoPath
            });

            await newService.save();

            res.status(201).json({
                message: 'Service added successfully!',
                service: newService
            });

        } catch (error) {
            console.log('Add Service Error:', error);

            if (req.file && fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
            }

            res.status(500).json({
                message: 'Unable to save service. Please try again.'
            });
        }
    }
);

// =====================================
// GET ALL SERVICES - ADMIN
// =====================================

app.get('/api/admin/services', verifyAdmin, async (req, res) => {
    try {
        const services = await Service.find().sort({ createdAt: -1 });

        res.status(200).json({
            count: services.length,
            services
        });

    } catch (error) {
        console.log('Fetch Services Error:', error);

        res.status(500).json({
            message: 'Unable to fetch services.'
        });
    }
});

// =====================================
// PUBLIC API: GET ACTIVE SERVICES
// =====================================

app.get('/api/services', async (req, res) => {
    try {
        const services = await Service.find({
            status: 'Active'
        }).sort({ createdAt: -1 });

        res.status(200).json(services);

    } catch (error) {
        console.log('Public Fetch Services Error:', error);

        res.status(500).json({
            message: 'Unable to fetch services.'
        });
    }
});

// =====================================
// GET ONE SERVICE - ADMIN
// =====================================

app.get('/api/admin/services/:id', verifyAdmin, async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                message: 'Invalid service ID.'
            });
        }

        const service = await Service.findById(req.params.id);

        if (!service) {
            return res.status(404).json({
                message: 'Service not found.'
            });
        }

        res.status(200).json({ service });

    } catch (error) {
        console.log('Fetch Single Service Error:', error);

        res.status(500).json({
            message: 'Unable to fetch service.'
        });
    }
});

// =====================================
// DELETE SERVICE
// =====================================

app.delete('/api/admin/services/:id', verifyAdmin, async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({
                message: 'Invalid service ID.'
            });
        }

        const service = await Service.findById(req.params.id);

        if (!service) {
            return res.status(404).json({
                message: 'Service not found.'
            });
        }

        if (service.photo) {
            const imagePath = path.join(
                __dirname,
                service.photo.replace(/^\/+/, '')
            );

            if (fs.existsSync(imagePath)) {
                fs.unlinkSync(imagePath);
            }
        }

        await Service.findByIdAndDelete(req.params.id);

        res.status(200).json({
            message: 'Service deleted successfully.'
        });

    } catch (error) {
        console.log('Delete Service Error:', error);

        res.status(500).json({
            message: 'Unable to delete service.'
        });
    }
});

// =====================================
// MULTER ERROR HANDLER
// =====================================

app.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                message: 'Photo size must not exceed 2 MB.'
            });
        }

        return res.status(400).json({
            message: error.message
        });
    }

    if (error) {
        return res.status(400).json({
            message: error.message || 'Upload error.'
        });
    }

    next();
});

// =====================================
// START SERVER
// =====================================

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});