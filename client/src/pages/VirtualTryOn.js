import React, { useState, useRef, useEffect } from 'react';
import TryOnFrame, { TryOnControls, composePhoto, START } from '../components/TryOnFrame';
import { FiCamera, FiDownload, FiRefreshCw, FiX, FiCheck, FiAperture } from 'react-icons/fi';
import { products as productApi, API_BASE_URL } from '../services/api';
import Header from '../components/Header';
import Footer from '../components/Footer';
import toast from 'react-hot-toast';

const VirtualTryOn = () => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [capturedImage, setCapturedImage] = useState(null);
  const [savedPhotos, setSavedPhotos] = useState([]);
  /* GO-LIVE brief §2: this page is a canvas-overlay fit PREVIEW, never a real
     AR try-on. Until an actual provider is wired (/api/config/features says so),
     the page says exactly that instead of simulating a promise silently. */
  const [tryOnLive, setTryOnLive] = useState(null);
  const [currentAngle, setCurrentAngle] = useState('front'); // front, left, right
  const [place, setPlace] = useState(START);

  useEffect(() => {
    fetch(`${API_BASE_URL}/config/features`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setTryOnLive(Boolean(d?.features?.virtualTryOn)))
      .catch(() => setTryOnLive(false));
    fetchProducts();
    return () => {
      stopCamera();
    };
  }, []);

  const fetchProducts = async () => {
    try {
      const response = await productApi.getAll({ limit: 20 });
      setProducts(response.data.products || []);
    } catch (error) {
      console.error('Error fetching products:', error);
      toast.error('Failed to load products');
    } finally {
      setLoading(false);
    }
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        setIsStreaming(true);
      }
    } catch (error) {
      console.error('Error accessing camera:', error);
      toast.error('Unable to access camera. Please check permissions.');
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const tracks = videoRef.current.srcObject.getTracks();
      tracks.forEach((track) => track.stop());
      videoRef.current.srcObject = null;
      setIsStreaming(false);
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !canvasRef.current) return;
    const frameImage = video.parentElement.querySelector('[data-testid="tryon-frame"]');
    try {
      composePhoto(canvasRef.current, video, frameImage, place);
      setCapturedImage(canvasRef.current.toDataURL('image/png'));
      toast.success('Photo captured!');
    } catch {
      toast.error('This product photo cannot be saved into a picture.');
    }
  };

  const savePhoto = () => {
    if (capturedImage) {
      const photo = {
        id: Date.now(),
        image: capturedImage,
        product: selectedProduct,
        angle: currentAngle,
        timestamp: new Date().toISOString(),
      };

      setSavedPhotos([...savedPhotos, photo]);
      setCapturedImage(null);
      toast.success('Photo saved!');
    }
  };

  const deletePhoto = (photoId) => {
    setSavedPhotos(savedPhotos.filter((p) => p.id !== photoId));
    toast.success('Photo deleted');
  };

  const rotateView = (angle) => {
    setCurrentAngle(angle);
    toast.success(`Switched to ${angle} view`);
  };

  /* Without an AR provider this is a hand-placed preview, and says so. */
  const previewOnly = tryOnLive === false && process.env.NODE_ENV === 'production';

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header />
      <main style={{ flex: 1, background: 'var(--bg-page)' }}>
        <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '40px 20px' }}>
          <h1 style={{ fontSize: '24px', fontWeight: 700, marginBottom: '8px', color: 'var(--primary)' }}>
            {previewOnly ? 'Frame preview' : 'Virtual Try-On'}
          </h1>
          <p style={{ fontSize: '16px', color: 'var(--text-secondary)', marginBottom: '32px' }}>
            See a frame on your own face: start the camera, then drag the frame into place. This is a look preview you
            position yourself, not a size fitting
          </p>

          <div className="tryon-grid">
            {/* Camera View */}
            <div>
              <div
                className="tryon-stage"
                style={{
                  background: '#000',
                  borderRadius: 'var(--radius)',
                  overflow: 'hidden',
                  position: 'relative',
                  marginBottom: '16px',
                }}
              >
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    transform: 'scaleX(-1)', // Mirror effect
                  }}
                />
                <canvas ref={canvasRef} style={{ display: 'none' }} />
                {isStreaming && selectedProduct?.images?.[0] && (
                  <TryOnFrame image={selectedProduct.images[0]} value={place} onChange={setPlace} />
                )}

                {!isStreaming && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'rgba(0,0,0,0.7)',
                      color: 'var(--text-white)',
                    }}
                  >
                    <button
                      onClick={startCamera}
                      style={{
                        padding: '16px 32px',
                        background: 'var(--brand)',
                        color: 'var(--text-white)',
                        border: 'none',
                        borderRadius: 'var(--radius-md)',
                        fontSize: '16px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <FiCamera size={20} />
                      Start Camera
                    </button>
                  </div>
                )}

                {isStreaming && selectedProduct && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '16px',
                      left: '16px',
                      background: 'rgba(0,0,0,0.7)',
                      color: 'var(--text-white)',
                      padding: '8px 16px',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '14px',
                    }}
                  >
                    Trying: {selectedProduct.title}
                  </div>
                )}
              </div>
              {isStreaming && selectedProduct && (
                <>
                  <p style={{ fontSize: 13 }}>Drag the frame onto your eyes, then adjust size and tilt.</p>
                  <TryOnControls value={place} onChange={setPlace} />
                </>
              )}

              {/* Controls */}
              {isStreaming && (
                <div style={{ display: 'flex', gap: '12px', marginBottom: '16px' }}>
                  <button
                    onClick={capturePhoto}
                    style={{
                      flex: 1,
                      padding: '12px',
                      background: 'var(--brand)',
                      color: 'var(--text-white)',
                      border: 'none',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '14px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                    }}
                  >
                    <FiCamera size={18} />
                    Capture Photo
                  </button>
                  <button
                    onClick={stopCamera}
                    style={{
                      padding: '12px 24px',
                      background: 'var(--danger)',
                      color: 'var(--text-white)',
                      border: 'none',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '14px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <FiX size={18} />
                    Stop
                  </button>
                </div>
              )}

              {/* Angle Selection */}
              {isStreaming && (
                <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                  {['front', 'left', 'right'].map((angle) => (
                    <button
                      key={angle}
                      onClick={() => rotateView(angle)}
                      style={{
                        flex: 1,
                        padding: '10px',
                        background: currentAngle === angle ? 'var(--brand)' : 'var(--bg-white)',
                        color: currentAngle === angle ? 'var(--text-white)' : 'var(--text-primary)',
                        border: `1px solid ${currentAngle === angle ? 'var(--brand)' : 'var(--border)'}`,
                        borderRadius: 'var(--radius-md)',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        textTransform: 'capitalize',
                      }}
                    >
                      {angle} View
                    </button>
                  ))}
                </div>
              )}

              {/* Captured Image Preview */}
              {capturedImage && (
                <div
                  style={{
                    background: 'var(--bg-white)',
                    borderRadius: 'var(--radius)',
                    padding: '16px',
                    marginBottom: '16px',
                  }}
                >
                  <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>Captured Photo</h3>
                  <img
                    src={capturedImage}
                    alt="Captured"
                    style={{
                      width: '100%',
                      borderRadius: 'var(--radius-md)',
                      marginBottom: '12px',
                    }}
                  />
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      onClick={savePhoto}
                      style={{
                        flex: 1,
                        padding: '10px',
                        background: 'var(--success)',
                        color: 'var(--text-white)',
                        border: 'none',
                        borderRadius: 'var(--radius-md)',
                        fontSize: '14px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                      }}
                    >
                      <FiCheck size={18} />
                      Save Photo
                    </button>
                    <button
                      onClick={() => setCapturedImage(null)}
                      style={{
                        padding: '10px 20px',
                        background: 'var(--bg-white)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        fontSize: '14px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Retake
                    </button>
                  </div>
                </div>
              )}

              {/* Saved Photos */}
              {savedPhotos.length > 0 && (
                <div
                  style={{
                    background: 'var(--bg-white)',
                    borderRadius: 'var(--radius)',
                    padding: '16px',
                  }}
                >
                  <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>
                    Saved Photos ({savedPhotos.length})
                  </h3>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                      gap: '12px',
                    }}
                  >
                    {savedPhotos.map((photo) => (
                      <div key={photo.id} style={{ position: 'relative' }}>
                        <img
                          src={photo.image}
                          alt="Saved"
                          style={{
                            width: '100%',
                            aspectRatio: '16/9',
                            objectFit: 'cover',
                            borderRadius: 'var(--radius-md)',
                          }}
                        />
                        <button
                          onClick={() => deletePhoto(photo.id)}
                          style={{
                            position: 'absolute',
                            top: '8px',
                            right: '8px',
                            background: 'rgba(0,0,0,0.7)',
                            color: 'var(--text-white)',
                            border: 'none',
                            borderRadius: '50%',
                            width: '28px',
                            height: '28px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <FiX size={16} />
                        </button>
                        <div
                          style={{
                            position: 'absolute',
                            bottom: '8px',
                            left: '8px',
                            background: 'rgba(0,0,0,0.7)',
                            color: 'var(--text-white)',
                            padding: '4px 8px',
                            borderRadius: 'var(--radius-xs)',
                            fontSize: '11px',
                            textTransform: 'capitalize',
                          }}
                        >
                          {photo.angle}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Product Selection */}
            <div>
              <div
                style={{
                  background: 'var(--bg-white)',
                  borderRadius: 'var(--radius)',
                  padding: '16px',
                  position: 'sticky',
                  top: '20px',
                }}
              >
                <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '16px' }}>Select Product</h3>

                {loading ? (
                  <div style={{ textAlign: 'center', padding: '20px' }}>
                    <div className="spinner" />
                  </div>
                ) : (
                  <div
                    style={{
                      maxHeight: '600px',
                      overflowY: 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                    }}
                  >
                    {products.map((product) => (
                      <div
                        key={product._id}
                        onClick={() => setSelectedProduct(product)}
                        style={{
                          padding: '12px',
                          border: `2px solid ${selectedProduct?._id === product._id ? 'var(--brand)' : 'var(--border)'}`,
                          borderRadius: 'var(--radius-md)',
                          cursor: 'pointer',
                          transition: 'all 0.2s',
                        }}
                      >
                        {product.images && product.images.length > 0 && (
                          <img
                            src={product.images[0]}
                            alt={product.title}
                            style={{
                              width: '100%',
                              height: '120px',
                              objectFit: 'cover',
                              borderRadius: 'var(--radius-sm)',
                              marginBottom: '8px',
                            }}
                          />
                        )}
                        <h4 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '4px' }}>{product.title}</h4>
                        <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                          {product.brand}
                        </p>
                        <p style={{ fontSize: '14px', fontWeight: 700, color: 'var(--brand)' }}>₹{product.price}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default VirtualTryOn;
