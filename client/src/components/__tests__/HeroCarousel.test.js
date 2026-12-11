/*
 * Render contract for the home carousel. This exists because the component
 * once shipped two different element shapes (campaign vs sample slides) into
 * the same .map and the home page crashed for every visitor whose database
 * had zero live banners. The API suites cannot see that class of bug — only
 * a render can. If this file ever feels slow, delete convenience instead of
 * deleting coverage.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { banners } from '../../services/api';
import HeroCarousel from '../HeroCarousel';

jest.mock('../../services/api', () => ({
  banners: { getActive: jest.fn() },
}));

const mount = () =>
  render(
    <MemoryRouter>
      <HeroCarousel />
    </MemoryRouter>
  );

describe('HeroCarousel render contract', () => {
  beforeEach(() => banners.getActive.mockReset());

  /*
   * The fallback is four PHOTOGRAPHS with no caption of ours (owner: "we'll add
   * our own images with text in them"), each linking to a real page. This used
   * to assert three labelled SVG placeholders; the shape of the contract is the
   * same - the strip must render something watchable with an empty banner board
   * - so it is asserted against the new creatives rather than deleted.
   */
  it('shows photo creatives with no overlay when no campaign exists (this used to CRASH)', async () => {
    banners.getActive.mockResolvedValue({ data: { success: true, banners: [] } });
    mount();
    const strip = await waitFor(() => screen.getByRole('region', { name: 'Featured' }));
    const links = strip.querySelectorAll('a');
    expect(links).toHaveLength(4);
    expect(links[0]).toHaveAttribute('href', '/category/sunglasses');
    const sources = [...strip.querySelectorAll('img')].map((img) => img.getAttribute('src') || '');
    expect(sources).toHaveLength(4);
    sources.forEach((src) => expect(src.startsWith('https://images.unsplash.com/')).toBe(true));
    // no caption text: the artwork carries the words
    expect(strip.textContent.trim()).toBe('');
  });

  it('survives API junk (missing fields, null entries) without throwing', async () => {
    banners.getActive.mockResolvedValue({ data: { banners: [{ _id: 'x1' }, null, undefined] } });
    mount();
    const strip = await waitFor(() => screen.getByRole('region', { name: 'Featured' }));
    expect(strip).toBeInTheDocument();
  });

  it('switches to live campaigns when they exist', async () => {
    banners.getActive.mockResolvedValue({
      data: {
        banners: [
          {
            _id: 'b1',
            title: 'Frame Week',
            linkUrl: '/products?tag=frames',
            images: { desktop: { url: 'https://cdn/x.jpg' } },
          },
        ],
      },
    });
    mount();
    await waitFor(() => expect(screen.getByLabelText('Frame Week')).toBeInTheDocument());
    expect(screen.getByLabelText('Frame Week')).toHaveAttribute('href', '/products?tag=frames');
  });
});
