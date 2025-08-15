# Overview

A Telegram sales bot designed for the Russian market, specializing in selling eSIM cards, foreign banking cards, card-obtaining tours, and cross-border payment services. The bot integrates with CryptoBot for cryptocurrency payments and provides a complete e-commerce solution with inventory management, order tracking, and admin controls.

# User Preferences

Preferred communication style: Simple, everyday language.

# System Architecture

## Bot Architecture
The application uses the **Telegraf framework** for Telegram Bot API integration, providing a robust foundation for handling user interactions, commands, and callbacks. The bot follows a command-driven architecture with inline keyboards for navigation and product selection.

## Database Design
**LowDB with JSON file storage** serves as the primary data persistence layer. This lightweight solution stores:
- User profiles and session data
- Order management and tracking
- Product inventory and catalog versioning
- Administrative data

The choice of JSON-based storage provides simplicity for deployment on Replit while maintaining data persistence across restarts.

## Payment Processing
**CryptoBot (Crypto Pay) integration** handles all cryptocurrency transactions. The system creates invoices, processes payments, and handles webhooks for payment confirmation. HMAC signature verification ensures webhook security and authenticity.

## Webhook Architecture
**Express.js server** manages two primary webhook endpoints:
- `/telegram` - Processes Telegram bot updates with webhook secret protection
- `/cryptobot` - Handles Crypto Pay payment callbacks with HMAC verification

## Security Model
- **Environment-based configuration** for sensitive tokens and API keys
- **HMAC signature verification** for payment webhooks
- **Admin role-based access control** using Telegram user IDs
- **Webhook secret protection** to prevent unauthorized access

## Internationalization
**Russian-first design** with all user interfaces, messages, and administrative functions in Russian language, specifically targeting the Russian-speaking market.

# External Dependencies

## Core Framework Dependencies
- **Telegraf 4.16.3** - Telegram Bot API framework for Node.js
- **Express 5.1.0** - Web server for webhook handling
- **LowDB 7.0.1** - Lightweight JSON database for local storage

## Payment Gateway
- **CryptoBot API** - Cryptocurrency payment processing service
- **Axios 1.11.0** - HTTP client for API communications

## Hosting Platform
- **Replit** - Cloud hosting platform with always-on capability
- **Public webhook endpoints** for Telegram and payment callbacks

## Environment Configuration
- **dotenv 17.2.1** - Environment variable management
- **Node.js crypto module** - HMAC signature verification for webhooks

## Third-party Services
- **Telegram Bot API** - Core messaging and user interaction platform
- **CryptoBot Crypto Pay API** - Cryptocurrency payment gateway with webhook support