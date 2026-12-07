import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin();

/** @type {import('next').NextConfig} */
const nextConfig = {
    output: "standalone",
    images: {
        remotePatterns: [
            {
                protocol: "https",
                hostname: "avatars.githubusercontent.com",
            },
            {
                protocol: "https",
                hostname: "images.unsplash.com",
            },
            {
                protocol: "https",
                hostname: "via.placeholder.com"
            }
        ],
    },
    // F1-22: content/about/*.md is bundled as text (About page).
    webpack: (config) => {
        config.module.rules.push({ test: /\.md$/, type: "asset/source" });
        return config;
    },
    experimental: {
        serverActions: {
            bodySizeLimit: "10gb"
        }
    }
};

export default withNextIntl(nextConfig);
