'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import { usePageTitle } from '@/hooks/usePageTitle';
import { formatCurrency } from '@/lib/utils';
import { convertToWebP } from '@/lib/image-utils';
import * as XLSX from 'xlsx';
import AdminActionFooter from '@/components/admin/AdminActionFooter';
import { Save, Plus, Download, FileUp, MoreHorizontal, Edit, Trash2 } from 'lucide-react';

interface Product {
  id: number;
  name: string;
  subtitle: string | null;
  description: string | null;
  sku: string | null;
  price: number;
  original_price: number | null;
  price_usd: number | null;
  price_with_iva: number | null;
  specs: string | null;
  stock_quantity: number;
  status: string;
  image_urls: string[] | null;
  category_id: number;
  cost: number | null;
  profit_percentage: number | null;
  brand_id: number;
  warehouse_id: string | null;
  auxiliary_warehouse_id: string | null;
  main_warehouse_stock: number;
  auxiliary_warehouse_stock: number;
  brands: { name: string } | null;
  offer_start_date: string | null;
  offer_end_date: string | null;
  last_trm_sync: string | null;
  tech_specs_url: string | null;
  product_type: string;
  rental_price: number | null;
  includes_iva: boolean;
}

interface Category {
  id: number;
  name: string;
}

interface Brand {
  id: number;
  name: string;
}

interface Warehouse {
  id: string;
  name: string;
  warehouse_type: string;
}

interface UserProfile {
  id: string;
  email: string | null;
  full_name: string | null;
  role: 'Admin' | 'Ejecutivo de cuenta' | null;
}

export default function AdminProductsPage() {
  usePageTitle('Productos');
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // State for product modal (Create/Edit)
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  
  // Image handling states - Supporting up to 5 images
  const [imagePreviewUrls, setImagePreviewUrls] = useState<{ id: string, url: string, file?: File, isExisting?: boolean }[]>([]);
  const [imagesToDelete, setImagesToDelete] = useState<string[]>([]);
  
  // Tech Specs handling state
  const [techSpecFile, setTechSpecFile] = useState<File | null>(null);
  const [existingTechSpecUrl, setExistingTechSpecUrl] = useState<string | null>(null);
  const [techSpecToDelete, setTechSpecToDelete] = useState<string | null>(null);

  const [isOfferActive, setIsOfferActive] = useState(false);
  const [productForm, setProductForm] = useState({
    name: '',
    description: '',
    category_id: '',
    brand_id: '',
    sku: '',
    price: '', // This will hold the OFFER price
    original_price: '', // This will hold the REGULAR price
    price_usd: '',
    price_with_iva: '',
    specs: '',
    stock_quantity: '',
    cost: '',
    profit_percentage: '',
    warehouse_id: '',
    auxiliary_warehouse_id: '',
    main_warehouse_stock: '',
    auxiliary_warehouse_stock: '',
    offer_start_date: '',
    offer_end_date: '',
    offer_discount_percentage: '',
    status: 'Activo', // Default status
    tech_specs_url: '',
    product_type: 'venta',
    rental_price: '',
    includes_iva: false as boolean | string,
  });

  const [trm, setTrm] = useState<number | null>(null);
  const [loadingTrm, setLoadingTrm] = useState(false);
  const [isBulkImportModalOpen, setIsBulkImportModalOpen] = useState(false);
  const [isFiltersVisible, setIsFiltersVisible] = useState(false);
  const [isImportMenuOpen, setIsImportMenuOpen] = useState(false);
  const [bulkImportData, setBulkImportData] = useState<any[]>([]);
  const [processedBulkData, setProcessedBulkData] = useState<any[]>([]);
  const [importErrors, setImportErrors] = useState<any[]>([]);
  const [isShowImportPreview, setIsShowImportPreview] = useState(false);
  const [isProcessingImport, setIsProcessingImport] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [isCargaMasivaDropdownOpen, setIsCargaMasivaDropdownOpen] = useState(false);
  const cargaMasivaRef = useRef<HTMLDivElement>(null);

  // State for filtering and searching
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('all'); // Change default to all
  const [selectedWarehouseTypeFilter, setSelectedWarehouseTypeFilter] = useState('all');
  const [selectedWarehouseFilter, setSelectedWarehouseFilter] = useState('all');

  // State for filter dropdowns visibility
  const [isFiltersDropdownOpen, setIsFiltersDropdownOpen] = useState(false);
  const filtersRef = useRef<HTMLDivElement>(null);

  // State for column visibility
  const [visibleColumns, setVisibleColumns] = useState({
    type: true,
    category: true,
    sku: true,
    price: true,
    mainWarehouse: true,
    auxWarehouse: true,
    stock: true,
    status: true,
  });
  const [isColumnDropdownOpen, setIsColumnDropdownOpen] = useState(false);
  const columnDropdownRef = useRef<HTMLDivElement>(null);

  // State for delete confirmation modal
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [duplicateSkuAlert, setDuplicateSkuAlert] = useState<{
    sku: string;
    existingName?: string;
  } | null>(null);

  // State for pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(8);

  const roundIvaPrice = (price: number): number => {
    const roundedBase = Math.round(price);
    const remainder = roundedBase % 1000;
    if (remainder === 0) return roundedBase;
    if (remainder <= 500) return Math.floor(roundedBase / 1000) * 1000 + 500;
    return Math.floor(roundedBase / 1000) * 1000 + 900;
  };

  useEffect(() => {
    const updateItemsPerPage = () => {
      if (window.innerWidth >= 1024) {
        setItemsPerPage(8); // Desktop
      } else {
        setItemsPerPage(5); // Mobile and Tablet
      }
    };

    updateItemsPerPage();
    window.addEventListener('resize', updateItemsPerPage);
    fetchUserProfile();
    return () => window.removeEventListener('resize', updateItemsPerPage);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filtersRef.current && !filtersRef.current.contains(event.target as Node)) {
        setIsFiltersDropdownOpen(false);
      }
      if (cargaMasivaRef.current && !cargaMasivaRef.current.contains(event.target as Node)) {
        setIsCargaMasivaDropdownOpen(false);
      }
      if (columnDropdownRef.current && !columnDropdownRef.current.contains(event.target as Node)) {
        setIsColumnDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      setError(null);
      const [productsPromise, categoriesPromise, brandsPromise, warehousesPromise, trmValue] = await Promise.all([
        supabase.from('products').select('*, brands(name)').order('created_at', { ascending: false }),
        supabase.from('categories').select('id, name').eq('status', 'Activo'),
        supabase.from('brands').select('id, name'),
        supabase.from('warehouses').select('id, name, warehouse_type').eq('status', 'Activo'),
        fetchTRM()
      ]);
      if (productsPromise.error) setError(`Error al cargar productos: ${productsPromise.error.message}`); 
      else {
        const productsData = productsPromise.data as Product[];
        setProducts(productsData);
        // Trigger TRM sync if needed
        await handleSyncTRM(productsData);
      }
      if (categoriesPromise.error) setError(prev => `${prev || ''}, ${categoriesPromise.error.message}`); else setCategories(categoriesPromise.data as Category[]);
      if (brandsPromise.error) setError(prev => `${prev || ''}, ${brandsPromise.error.message}`); else setBrands(brandsPromise.data as Brand[]);
      if (warehousesPromise.error) setError(prev => `${prev || ''}, ${warehousesPromise.error.message}`); else setWarehouses(warehousesPromise.data as Warehouse[]);
      setLoading(false);
    };
    fetchData();
  }, []);

  const fetchUserProfile = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      if (profile) setCurrentUserProfile(profile);
    }
  };

  const fetchTRM = async () => {
    setLoadingTrm(true);
    try {
      // DolarApi.com - Tasa Representativa del Mercado (TRM Oficial)
      let rawTrm: number | null = null;
      try {
        const trmRes = await fetch('https://co.dolarapi.com/v1/trm');
        const trmData = await trmRes.json();
        if (trmData && typeof trmData.valor === 'number') {
          rawTrm = trmData.valor;
        }
      } catch {
        // Fallback a cotizaciones/usd
      }
      if (!rawTrm) {
        const response = await fetch('https://co.dolarapi.com/v1/cotizaciones/usd');
        const data = await response.json();
        if (data && (data.venta || data.compra)) {
          rawTrm = data.venta || data.compra;
        }
      }
      if (rawTrm) {
        // Aproximar a la decena más cercana (ej. 3269.88 -> 3270)
        const roundedTrm = Math.round(rawTrm / 10) * 10;
        setTrm(roundedTrm);
        return roundedTrm;
      }
      return null;
    } catch (err) {
      console.error("Error fetching TRM from DolarApi:", err);
      return null;
    } finally {
      setLoadingTrm(false);
    }
  };

  const handleSyncTRM = async (currentProducts: Product[]) => {
    const currentTrm = await fetchTRM();
    if (!currentTrm) return;

    const today = new Date().toISOString().split('T')[0];
    const productsToSync = currentProducts.filter(p => {
      if (!p.price_usd || p.price_usd <= 0) return false;
      const expectedCost = Math.round(p.price_usd * currentTrm);
      const notSyncedToday = !p.last_trm_sync || p.last_trm_sync.split('T')[0] !== today;
      const costDiffers = p.cost !== expectedCost;
      return notSyncedToday || costDiffers;
    });

    if (productsToSync.length === 0) return;

    console.log(`Sincronizando ${productsToSync.length} productos con TRM: ${currentTrm}`);

    const updates = productsToSync.map(p => {
      const newCost = Math.round(p.price_usd! * currentTrm);
      const profitPct = p.profit_percentage || 0;
      const ventaSugerida = newCost * (1 + profitPct / 100);
      const finalRounded = roundIvaPrice(Math.round(ventaSugerida * 1.19));
      const baseAjustada = Math.round(finalRounded / 1.19);
      const margenReal = ((baseAjustada / newCost) - 1) * 100;

      return {
        id: p.id,
        cost: newCost,
        original_price: baseAjustada,
        price: baseAjustada,
        price_with_iva: finalRounded,
        profit_percentage: margenReal,
        last_trm_sync: new Date().toISOString()
      };
    });

    // Perform updates in batch (Supabase doesn't support bulk update with different values easily in a single call without RPC, 
    // but we can do it one by one or via a loop for now or a custom RPC)
    // For simplicity and to avoid too many RPCs, we'll do them one by one or in a Promise.all
    try {
      await Promise.all(updates.map(u => 
        supabase.from('products').update({ 
          cost: u.cost,
          original_price: u.original_price,
          price: u.price, 
          price_with_iva: u.price_with_iva,
          profit_percentage: u.profit_percentage,
          last_trm_sync: u.last_trm_sync 
        }).eq('id', u.id)
      ));
      
      // Refresh products list after sync
      const { data: refreshedProducts } = await supabase.from('products').select('*, brands(name)').order('created_at', { ascending: false });
      if (refreshedProducts) setProducts(refreshedProducts as Product[]);
    } catch (err) {
      console.error("Error syncing TRM prices:", err);
    }
  };

  const filteredProducts = useMemo(() => {
    return products.filter(product => {
      const searchTermLower = searchTerm.toLowerCase();
      const productCategory = categories.find(c => c.id === product.category_id)?.name.toLowerCase() || '';
      const productBrand = product.brands?.name.toLowerCase() || '';
      const productStatus = product.status === 'Archivado' ? 'inactivo' : product.status.toLowerCase();
      
      const matchesSearch = searchTermLower === '' || 
        product.name.toLowerCase().includes(searchTermLower) || 
        (product.sku && product.sku.toLowerCase().includes(searchTermLower)) || 
        (product.description && product.description.toLowerCase().includes(searchTermLower)) ||
        productBrand.includes(searchTermLower) ||
        productCategory.includes(searchTermLower) ||
        product.price.toString().includes(searchTermLower) ||
        product.stock_quantity.toString().includes(searchTermLower) ||
        productStatus.includes(searchTermLower);

      const matchesCategory = selectedCategoryFilter === 'all' || product.category_id?.toString() === selectedCategoryFilter;
      const matchesStatus = selectedStatusFilter === 'all' || 
        (selectedStatusFilter === 'Inactivo' ? product.status === 'Archivado' : product.status === selectedStatusFilter);
      const matchesWarehouseType = selectedWarehouseTypeFilter === 'all' || product.product_type === selectedWarehouseTypeFilter;
      const matchesWarehouse = selectedWarehouseFilter === 'all' || product.warehouse_id === selectedWarehouseFilter || product.auxiliary_warehouse_id === selectedWarehouseFilter;
      
      return matchesSearch && matchesCategory && matchesStatus && matchesWarehouseType && matchesWarehouse;
    });
  }, [products, searchTerm, selectedCategoryFilter, selectedStatusFilter, selectedWarehouseTypeFilter, selectedWarehouseFilter, categories]);

  // Pagination calculations
  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage);
  const paginatedProducts = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredProducts.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredProducts, currentPage, itemsPerPage]);

  const handleOpenCreateModal = () => {
    setProductToEdit(null);
    setIsOfferActive(false);
    setFormError(null);
    setProductForm({ 
      name: '', 
      description: '', 
      category_id: '', 
      brand_id: '', 
      sku: '', 
      price: '', 
      original_price: '', 
      price_usd: '',
      price_with_iva: '',
      specs: '',
      stock_quantity: '', 
      cost: '',
      profit_percentage: '',
      warehouse_id: '',
      auxiliary_warehouse_id: '',
      main_warehouse_stock: '0',
      auxiliary_warehouse_stock: '0',
      offer_start_date: '', 
      offer_end_date: '', 
      offer_discount_percentage: '',
      status: 'Activo',
      tech_specs_url: '',
      product_type: 'venta',
      rental_price: '',
      includes_iva: false,
    });
    setImagePreviewUrls([]);
    setImagesToDelete([]);
    setTechSpecFile(null);
    setExistingTechSpecUrl(null);
    setTechSpecToDelete(null);
    setIsProductModalOpen(true);
    fetchTRM(); // Also fetch TRM when opening create modal
  };
  
  const formatDateTimeLocal = (dateString: string | null) => {
    if (!dateString) return '';
    return dateString.slice(0, 16);
  };

  const parseImageUrls = (urls: any): string[] => {
    if (!urls) return [];
    if (Array.isArray(urls)) return urls;
    if (typeof urls === 'string') {
        try {
            const parsed = JSON.parse(urls);
            return Array.isArray(parsed) ? parsed : [urls];
        } catch (e) {
            return [urls];
        }
    }
    return [];
  };

  const handleOpenEditModal = (product: Product) => {
    setProductToEdit(product);
    setFormError(null);
    const isOffer = !!product.original_price && product.original_price > 0 && Number(product.price) < Number(product.original_price);
    setIsOfferActive(isOffer);
    setProductForm({
        name: product.name,
        description: product.description || '',
        category_id: product.category_id?.toString() || '',
        brand_id: product.brand_id?.toString() || '',
        sku: product.sku || '',
        price: isOffer ? product.price.toString() : '',
        original_price: isOffer ? product.original_price!.toString() : product.price.toString(),
        price_usd: product.price_usd?.toString() || '',
        price_with_iva: product.price_with_iva?.toString() || '',
        specs: product.specs || '',
        stock_quantity: product.stock_quantity.toString(),
        cost: product.cost?.toString() || '',
        profit_percentage: product.profit_percentage?.toString() || '',
        warehouse_id: product.warehouse_id || '',
        auxiliary_warehouse_id: product.auxiliary_warehouse_id || '',
        main_warehouse_stock: product.main_warehouse_stock?.toString() || '0',
        auxiliary_warehouse_stock: product.auxiliary_warehouse_stock?.toString() || '0',
        offer_start_date: formatDateTimeLocal(product.offer_start_date),
        offer_end_date: formatDateTimeLocal(product.offer_end_date),
        offer_discount_percentage: isOffer 
            ? ((1 - Number(product.price) / Number(product.original_price)) * 100).toFixed(2) 
            : '',
        status: product.status === 'Archivado' ? 'Inactivo' : (product.status || 'Activo'),
        tech_specs_url: product.tech_specs_url || '',
        product_type: product.product_type || 'venta',
        rental_price: product.rental_price?.toString() || '',
        includes_iva: product.includes_iva || false,
    });
    
    setTechSpecFile(null);
    setExistingTechSpecUrl(product.tech_specs_url || null);
    setTechSpecToDelete(null);

    const urls = parseImageUrls(product.image_urls);
    setImagePreviewUrls(urls.map(url => ({ id: Math.random().toString(36).substr(2, 9), url, isExisting: true })));
    setImagesToDelete([]);
    setIsProductModalOpen(true);
  };

  const handleCloseModal = () => setIsProductModalOpen(false);
  
  const harmonizePrice = (fieldName: string, value: string) => {
    setProductForm(prev => {
        const costNum = parseFloat(prev.cost || '0');
        const profitPctNum = parseFloat(prev.profit_percentage || '0');
        const originalPriceNum = parseFloat(prev.original_price || '0');
        
        // Final Price based on current values (rounded)
        let finalRounded = 0;
        if (fieldName === 'original_price') {
            finalRounded = roundIvaPrice(Math.round(parseFloat(value) * 1.19));
        } else if (fieldName === 'profit_percentage') {
            const ventaSugerida = costNum * (1 + parseFloat(value) / 100);
            finalRounded = roundIvaPrice(Math.round(ventaSugerida * 1.19));
        } else if (fieldName === 'cost') {
            const ventaSugerida = parseFloat(value) * (1 + profitPctNum / 100);
            finalRounded = roundIvaPrice(Math.round(ventaSugerida * 1.19));
        } else {
            // Default snap based on existing original_price
            finalRounded = roundIvaPrice(Math.round(originalPriceNum * 1.19));
        }

        const baseAjustada = Math.round(finalRounded / 1.19);
        const newState = { ...prev, [fieldName]: value, price_with_iva: finalRounded.toString(), original_price: baseAjustada.toString() };
        
        // Recalculate profit percentage for consistency
        const currentCost = fieldName === 'cost' ? parseFloat(value) : costNum;
        if (currentCost > 0) {
            const margenReal = ((baseAjustada / currentCost) - 1) * 100;
            newState.profit_percentage = margenReal.toFixed(2);
        }

        return newState;
    });
  };

  const handleFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    
    setProductForm(prev => {
        const newState = { ...prev, [name]: value };
        
        // Bidirectional Offer Calculation
        if (name === 'price' && isOfferActive && prev.original_price) {
            const original = parseFloat(prev.original_price);
            const offer = parseFloat(value);
            if (original > 0 && !isNaN(offer)) {
                newState.offer_discount_percentage = ((1 - offer / original) * 100).toFixed(2);
            } else {
                newState.offer_discount_percentage = '';
            }
        } else if (name === 'offer_discount_percentage' && isOfferActive && prev.original_price) {
            const original = parseFloat(prev.original_price);
            const discount = parseFloat(value);
            if (original > 0 && !isNaN(discount)) {
                newState.price = Math.round(original * (1 - discount / 100)).toString();
            } else {
                newState.price = '';
            }
        }
        
        return newState;
    });
    
    if (formError) setFormError(null);
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
        const files = Array.from(e.target.files);
        const currentCount = imagePreviewUrls.length;
        const remaining = 5 - currentCount;
        
        if (remaining <= 0) {
            alert('Solo puedes subir un máximo de 5 imágenes.');
            return;
        }

        const newFiles = files.slice(0, remaining);
        const newPreviews = newFiles.map(file => ({
            id: Math.random().toString(36).substr(2, 9),
            url: URL.createObjectURL(file),
            file,
            isExisting: false
        }));

        setImagePreviewUrls(prev => [...prev, ...newPreviews]);
        if (formError) setFormError(null);
    }
  };
  
  const handleRemoveImage = (previewId: string) => {
    const previewToRemove = imagePreviewUrls.find(p => p.id === previewId);
    if (previewToRemove?.isExisting) {
        setImagesToDelete(prev => [...prev, previewToRemove.url]);
    }
    setImagePreviewUrls(prev => prev.filter(p => p.id !== previewId));
  };
  
  const handleTechSpecChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
        const file = e.target.files[0];
        const allowedTypes = [
            'application/pdf',
            'image/png',
            'image/jpeg',
            'image/jpg',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        ];
        
        if (!allowedTypes.includes(file.type) && !file.name.match(/\.(pdf|png|jpe?g|docx|xlsx)$/i)) {
            alert('Formato de archivo no permitido. Solo PDF, PNG, JPG, DOCX, XLSX.');
            return;
        }
        
        if (file.size > 10 * 1024 * 1024) { // 10MB limit
            alert('El archivo es demasiado grande. Máximo 10MB.');
            return;
        }

        setTechSpecFile(file);
        if (existingTechSpecUrl) {
            setTechSpecToDelete(existingTechSpecUrl);
            setExistingTechSpecUrl(null);
        }
    }
  };

  const handleRemoveTechSpec = () => {
      if (existingTechSpecUrl) {
          setTechSpecToDelete(existingTechSpecUrl);
          setExistingTechSpecUrl(null);
      }
      setTechSpecFile(null);
  };
  
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (productToEdit) await handleUpdateProduct(); else await handleCreateProduct();
  };

  const saveProduct = async (isEditing: boolean) => {
    setIsSubmitting(true);
    setFormError(null);

    const { name, description, category_id, brand_id, sku, price, original_price, main_warehouse_stock, auxiliary_warehouse_stock, offer_start_date, offer_end_date, status, price_usd, price_with_iva, specs, cost, profit_percentage, warehouse_id, auxiliary_warehouse_id, product_type, rental_price, includes_iva } = productForm;
    const totalStock = (parseInt(main_warehouse_stock || '0') + parseInt(auxiliary_warehouse_stock || '0'));

    const isRental = product_type === 'alquiler';

    if (!name || !description || !category_id || !brand_id || !sku || !warehouse_id) {
      setFormError('Todos los campos marcados con * son obligatorios, incluyendo la Bodega Principal.');
      setIsSubmitting(false); return;
    }
    if (isRental && !rental_price) {
      setFormError('El valor del producto en alquiler es obligatorio.');
      setIsSubmitting(false); return;
    }
    if (!isRental && !original_price) {
      setFormError('El precio de venta es obligatorio.');
      setIsSubmitting(false); return;
    }
    if(isOfferActive && (!price || !offer_start_date || !offer_end_date)) {
      setFormError('Si la oferta está activa, el precio de oferta y las fechas de inicio/fin son obligatorios.');
      setIsSubmitting(false); return;
    }

    // Validation: At least one image required
    if (imagePreviewUrls.length === 0) {
      setFormError('Debe subir al menos una imagen para el producto.');
      setIsSubmitting(false); return;
    }

    // Validation: Enforce data completion for Activation
    if (status === 'Activo') {
        const missingFields: string[] = [];
        if (!name) missingFields.push('Nombre');
        if (!description) missingFields.push('Descripción');
        if (!category_id) missingFields.push('Categoría');
        if (!brand_id) missingFields.push('Marca');
        if (!sku) missingFields.push('SKU');
        if (!isRental && !original_price) missingFields.push('Precio');
        if (isRental && !rental_price) missingFields.push('Valor de Alquiler');
        
        if (missingFields.length > 0 || imagePreviewUrls.length === 0) {
            setFormError(`No se puede activar el producto. Faltan campos obligatorios o imágenes.`);
            setIsSubmitting(false);
            return;
        }
    }

    const cleanedSku = sku.trim();

    try {
        const localDuplicate = products.find(
            p =>
                (!isEditing || !productToEdit || p.id !== productToEdit.id) &&
                (p.sku || '').trim().toLowerCase() === cleanedSku.toLowerCase()
        );

        if (localDuplicate) {
            setDuplicateSkuAlert({
                sku: cleanedSku,
                existingName: localDuplicate.name || undefined,
            });
            setIsSubmitting(false);
            return;
        }

        const { data: existingSku, error: skuError } = await supabase
            .from('products')
            .select('id, name, sku')
            .ilike('sku', cleanedSku)
            .neq('id', isEditing && productToEdit ? productToEdit.id : -1);

        if (skuError) throw skuError;

        if (existingSku && existingSku.length > 0) {
            setDuplicateSkuAlert({
                sku: cleanedSku,
                existingName: existingSku[0].name || undefined,
            });
            setIsSubmitting(false);
            return;
        }
    } catch (err: any) {
        console.error("Error validando SKU:", err);
        setFormError(`Error al validar el SKU: ${err.message}`);
        setIsSubmitting(false);
        return;
    }

    const finalPrice = isOfferActive ? parseFloat(price) : parseFloat(original_price);
    const finalOriginalPrice = isOfferActive ? parseFloat(original_price) : null;
    const finalOfferStartDate = isOfferActive ? new Date(offer_start_date).toISOString() : null;
    const finalOfferEndDate = isOfferActive ? new Date(offer_end_date).toISOString() : null;

    const uploadedFileNames: string[] = [];

    try {
      // 1. Upload new images to Cloudflare R2
      const finalUrls: string[] = [];
      for (const preview of imagePreviewUrls) {
        if (preview.isExisting) {
          finalUrls.push(preview.url);
        } else if (preview.file) {
          const file = preview.file;
          
          // Optimization: Convert to WebP on the fly
          const webpBlob = await convertToWebP(file);
          const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}.webp`;

          // Request presigned URL from our API
          const presignedRes = await fetch('/api/upload/presigned', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName,
              contentType: 'image/webp',
              folder: 'productos'
            })
          });

          if (!presignedRes.ok) throw new Error('Error al obtener URL de subida');
          const { signedUrl, publicUrl } = await presignedRes.json();

          // Upload directly to Cloudflare R2
          const uploadRes = await fetch(signedUrl, {
            method: 'PUT',
            body: webpBlob,
            headers: { 'Content-Type': 'image/webp' }
          });

          if (!uploadRes.ok) throw new Error('Error al subir imagen a Cloudflare');
          
          finalUrls.push(publicUrl);
        }
      }

      // 2. Delete removed images from storage (Both Supabase and R2)
      if (imagesToDelete.length > 0) {
        for (const urlToDelete of imagesToDelete) {
            try {
                const urlObj = new URL(urlToDelete);
                if (urlObj.hostname.includes('r2.dev')) {
                    // It's an R2 image, call our DELETE API
                    await fetch('/api/upload/presigned', {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ publicUrl: urlToDelete })
                    });
                } else if (urlObj.hostname.includes('supabase.co')) {
                    // It's an old Supabase image
                    const pathParts = urlObj.pathname.split('/');
                    const fileName = pathParts[pathParts.length - 1];
                    await supabase.storage.from('product_images').remove([fileName]);
                }
            } catch (err) {
                console.error("Error deleting image from storage:", err);
            }
        }
      }

      // 3. Upload Tech Spec to Cloudflare R2 if it changed
      let finalTechSpecUrl = existingTechSpecUrl;
      
      if (techSpecFile) {
          const file = techSpecFile;
          const extMatch = file.name.match(/\.(pdf|png|jpe?g|docx|xlsx)$/i);
          const ext = extMatch ? extMatch[0] : '.pdf';
          const fileName = `${Date.now()}-techspec-${Math.random().toString(36).substring(2, 9)}${ext}`;

          const presignedRes = await fetch('/api/upload/presigned', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName,
              contentType: file.type || 'application/octet-stream',
              folder: 'productos'
            })
          });

          if (!presignedRes.ok) throw new Error('Error al obtener URL de subida para ficha técnica');
          const { signedUrl, publicUrl } = await presignedRes.json();

          const uploadRes = await fetch(signedUrl, {
            method: 'PUT',
            body: file,
            headers: { 'Content-Type': file.type || 'application/octet-stream' }
          });

          if (!uploadRes.ok) throw new Error('Error al subir ficha técnica a Cloudflare');
          
          finalTechSpecUrl = publicUrl;
      }
      
      // 4. Delete removed tech spec from R2
      if (techSpecToDelete) {
          try {
              const urlObj = new URL(techSpecToDelete);
              if (urlObj.hostname.includes('r2.dev')) {
                  await fetch('/api/upload/presigned', {
                      method: 'DELETE',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ publicUrl: techSpecToDelete })
                  });
              }
          } catch (err) {
              console.error("Error deleting tech spec from storage:", err);
          }
      }

    const dbStatus = status === 'Inactivo' ? 'Archivado' : status;

    const productData = { 
          name, 
          description, 
          category_id: parseInt(category_id), 
          brand_id: parseInt(brand_id), 
          sku: cleanedSku, 
          price: isRental ? (rental_price ? parseFloat(rental_price as string) : null) : finalPrice, 
          original_price: isRental ? null : finalOriginalPrice, 
          price_usd: isRental ? null : (price_usd ? parseFloat(price_usd as string) : null),
          price_with_iva: isRental 
            ? (includes_iva && rental_price ? Math.round(parseFloat(rental_price as string) * 1.19) : null)
            : (price_with_iva ? parseFloat(price_with_iva as string) : null),
          specs: specs || null,
          stock_quantity: totalStock,
          main_warehouse_stock: parseInt(main_warehouse_stock || '0'),
          auxiliary_warehouse_stock: parseInt(auxiliary_warehouse_stock || '0'),
          cost: isRental ? null : (cost ? parseFloat(cost as string) : null),
          profit_percentage: isRental ? null : (profit_percentage ? parseFloat(profit_percentage as string) : null),
          image_urls: finalUrls, 
          status: dbStatus, 
          offer_start_date: finalOfferStartDate, 
          offer_end_date: finalOfferEndDate,
          warehouse_id: warehouse_id || null,
          auxiliary_warehouse_id: auxiliary_warehouse_id || null,
          last_trm_sync: price_usd ? new Date().toISOString() : null,
          tech_specs_url: finalTechSpecUrl,
          product_type: product_type || 'venta',
          rental_price: isRental && rental_price ? parseFloat(rental_price as string) : null,
          includes_iva: isRental ? !!includes_iva : false,
      };
      
      if (isEditing && productToEdit) {
        const { data, error } = await supabase.from('products').update(productData).eq('id', productToEdit.id).select('*, brands(name)');
        if (error) throw error;
        alert('Producto actualizado con éxito.');
        setProducts(prev => prev.map(p => p.id === productToEdit.id ? data[0] as Product : p));
      } else {
        const { data, error } = await supabase.from('products').insert([productData]).select('*, brands(name)');
        if (error) throw error;
        alert('Producto creado con éxito.');
        setProducts(prev => [data[0] as Product, ...prev]);
      }
      handleCloseModal();
    } catch (err: any) {
      console.error('Error details:', {
        message: err.message,
        details: err.details,
        hint: err.hint,
        code: err.code
      });
      const errMsg = (err?.message || '').toLowerCase();
      if (err?.code === '23505' || errMsg.includes('duplicate key') || errMsg.includes('unique constraint')) {
        setDuplicateSkuAlert({
          sku: cleanedSku,
        });
      } else {
        setFormError(`Error al guardar producto: ${err.message || 'Error desconocido'}`);
      }
      // Rollback newly uploaded files if DB save fails
      if(uploadedFileNames.length > 0) await supabase.storage.from('product_images').remove(uploadedFileNames);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateProduct = () => saveProduct(false);
  const handleUpdateProduct = () => saveProduct(true);

  const openDeleteModal = (product: Product) => { setProductToDelete(product); setIsDeleteModalOpen(true); };
  const closeDeleteModal = () => { setProductToDelete(null); setIsDeleteModalOpen(false); };

  const handleConfirmDelete = async () => {
    if (!productToDelete) return; 
    setIsDeleting(true);
    try {
      // 1. First attempt to delete from the database
      const { error: dbError } = await supabase.from('products').delete().eq('id', productToDelete.id);
      
      if (dbError) {
        // Handle Foreign Key constraint error (it has sales history)
        const isForeignKeyError = dbError.code === '23503' || 
                                 dbError.message?.toLowerCase().includes('foreign key constraint');

        if (isForeignKeyError) {
          alert("Este elemento no se puede eliminar ya que está enlazado con pedidos u otros registros.");
          setIsDeleting(false);
          return;
        }
        throw dbError;
      }

      // 2. If deletion was successful, NOW clean up images from storage
      const urls = parseImageUrls(productToDelete.image_urls);
      if (urls.length > 0) {
        for (const urlToDelete of urls) {
            try {
                const urlObj = new URL(urlToDelete);
                if (urlObj.hostname.includes('r2.dev')) {
                    await fetch('/api/upload/presigned', {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ publicUrl: urlToDelete })
                    });
                } else if (urlObj.hostname.includes('supabase.co')) {
                    const pathParts = urlObj.pathname.split('/');
                    const fileName = pathParts[pathParts.length - 1];
                    await supabase.storage.from('product_images').remove([fileName]);
                }
            } catch (err) {
                console.error("Error deleting image during product deletion:", err);
            }
        }
      }

      alert("Producto eliminado por completo."); 
      setProducts(products.filter(p => p.id !== productToDelete.id)); 
      closeDeleteModal();
    } catch (err: any) { 
      alert(`Error al eliminar el producto: ${err.message}`);
    } finally { 
      setIsDeleting(false); 
    }
  };

  const toggleStatus = async (product: Product) => {
    const newStatus = product.status === 'Activo' ? 'Archivado' : 'Activo';
    
    // Incomplete products cannot be activated
    if (newStatus === 'Activo') {
        const urls = parseImageUrls(product.image_urls);
        if (!product.sku || !product.description || !product.brand_id || !product.category_id || urls.length === 0) {
            alert("No se puede activar un producto incompleto. Por favor, completa SKU, Descripción, Marca, Categoría e Imágenes.");
            return;
        }
    }

    try {
      const { error: updateError } = await supabase
        .from('products')
        .update({ status: newStatus })
        .eq('id', product.id);

      if (updateError) throw updateError;

      setProducts(prev => prev.map(p => p.id === product.id ? { ...p, status: newStatus } : p));
    } catch (err: any) {
      alert(`Error al cambiar el estado: ${err.message}`);
    }
  };

  const handleExport = () => {
    if (!filteredProducts.length) { alert("No hay productos para exportar."); return; }
    const exportData = filteredProducts.map(p => ({ ID: p.id, Nombre: p.name, Descripción: p.description || '', SKU: p.sku || 'N/A', Precio: p.price, Stock: p.stock_quantity, Estado: p.status, Categoría: categories.find(c => c.id === p.category_id)?.name || 'N/A', Marca: p.brands?.name || 'N/A' }));
    const ws = XLSX.utils.json_to_sheet(exportData); 
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Productos"); 
    XLSX.writeFile(wb, "mundolar-productos.xlsx");
  };
 
  const handleDownloadTemplate = () => {
    const templateData = [
      {
        BODEGA_P: "01",
        BODEGA_A: "02",
        SKU: "RAD-001",
        IDMARCA: 1,
        IDCATEGORIA: 1,
        NOMBRE: "Radio Motorola DEP450",
        DESCRIPCIÓN: "Radio portátil digital/analógico",
        ESPECTEC: "16 canales, UHF/VHF",
        COSTOUSD: 250,
        COSTO: 1000000,
        PORVENTA: 20,
        VALORVENTA: 1200000,
        "VALOR+IVA": 1428000,
        ALQUILER: "T",
        VALOR_ALQUILER: 150000,
        INCLUYE_IVA: "T",
        STOCK_P: 10,
        STOCK_A: 5
      }
    ];
    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Plantilla_Cargue");
    XLSX.writeFile(wb, "plantilla-mundolar-productos.xlsx");
  };

  const handleBulkImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const bstr = evt.target?.result;
      const wb = XLSX.read(bstr, { type: 'binary' });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json(ws);
      
      if (data.length === 0) {
        alert("El archivo está vacío.");
        return;
      }

      setBulkImportData(data);
      await processBulkImport(data);
    };
    reader.readAsBinaryString(file);
    // Reset input
    e.target.value = '';
  };

  const processBulkImport = async (data: any[]) => {
    setIsProcessingImport(true);
    setImportProgress(0);
    const errors: any[] = [];
    const processed: any[] = [];
    
    // Ensure we have TRM if needed
    let currentTrm = trm;
    if (!currentTrm) {
        currentTrm = await fetchTRM();
    }

    const total = data.length;
    for (let i = 0; i < data.length; i++) {
        const row = data[i];
        // Simulate processing delay to show progress bar
        if (total > 10 && i % Math.ceil(total / 10) === 0) {
            await new Promise(r => setTimeout(r, 100));
        }
        setImportProgress(Math.round(((i + 1) / total) * 100));

        const sku = row.SKU?.toString() || '';
        const brandId = parseInt(row.IDMARCA) || 0;
        const catId = parseInt(row.IDCATEGORIA) || 0;
        const name = row.NOMBRE?.toString() || '';
        const desc = row.DESCRIPCIÓN?.toString() || '';
        const specs = row.ESPECTEC?.toString() || '';
        
        const rawCostUsd = parseFloat(row.COSTOUSD) || 0;
        let rawCostCop = parseFloat(row.COSTO) || 0;
        const profitPct = parseFloat(row.PORVENTA) || 0;
        let valVenta = parseFloat(row.VALORVENTA) || 0;
        let valIvaPlus = parseFloat(row["VALOR+IVA"]) || 0;
        
        // New Columns
        const warehouseId = row.BODEGA_P?.toString() || '';
        const auxWarehouseId = row.BODEGA_A?.toString() || '';
        const mainStock = parseInt(row.STOCK_P) || 0;
        const auxStock = parseInt(row.STOCK_A) || 0;
        const totalStock = mainStock + auxStock;
        
        // Alquiler e IVA Columns
        const isAlquiler = row.ALQUILER?.toString().trim().toUpperCase() === 'T';
        const rentalPrice = parseFloat(row.VALOR_ALQUILER) || 0;
        const incluyeIva = row.INCLUYE_IVA?.toString().trim().toUpperCase() === 'T';

        // 1. Calculate Cost if USD is provided but COP is empty
        if (rawCostUsd > 0 && rawCostCop <= 0 && currentTrm) {
            rawCostCop = Math.round(rawCostUsd * currentTrm);
        }

        // 2 & 3. Calculate Sale Price with Rounding Adjustment
        let profitPctCalculated = profitPct;
        if (profitPct > 0 && rawCostCop > 0) {
            const ventaSugerida = rawCostCop * (1 + profitPct / 100);
            valIvaPlus = roundIvaPrice(Math.round(ventaSugerida * 1.19));
            valVenta = Math.round(valIvaPlus / 1.19);
            profitPctCalculated = ((valVenta / rawCostCop) - 1) * 100;
        } else if (valVenta > 0) {
            valIvaPlus = roundIvaPrice(Math.round(valVenta * 1.19));
            valVenta = Math.round(valIvaPlus / 1.19);
            if (rawCostCop > 0) {
                profitPctCalculated = ((valVenta / rawCostCop) - 1) * 100;
            }
        }

        const rowErrors: string[] = [];
        if (!sku) rowErrors.push('Agregar SKU');
        if (!name) rowErrors.push('Agregar Nombre');
        if (brandId <= 0) rowErrors.push('Agregar Marca');
        if (catId <= 0) rowErrors.push('Agregar Categoría');
        if (!desc) rowErrors.push('Agregar Descripción');
        if (!isAlquiler && rawCostCop <= 0 && valVenta <= 0) rowErrors.push('Agregar Precio/Costo');
        if (isAlquiler && rentalPrice <= 0) rowErrors.push('Agregar Valor Alquiler');
        if (totalStock <= 0) rowErrors.push('Sin stock definido');
        if (!warehouseId) rowErrors.push('Falta Bodega P');
        
        // Mandatory Image Observation
        rowErrors.push('Agregar imagen');

        // Validate Brand and Category exist
        const brand = brands.find(b => b.id === brandId);
        const category = categories.find(c => c.id === catId);
        const warehouse = warehouses.find(w => w.id === warehouseId);
        const auxWarehouse = auxWarehouseId ? warehouses.find(w => w.id === auxWarehouseId) : null;

        if (!brand && brandId) rowErrors.push(`IDMARCA "${brandId}" no existe`);
        if (!category && catId) rowErrors.push(`IDCATEGORIA "${catId}" no existe`);
        
        let validWarehouseId = warehouseId;
        if (!warehouse && warehouseId) {
            rowErrors.push(`Bodega P "${warehouseId}" no existe`);
            validWarehouseId = '';
        } else if (warehouse) {
            if (isAlquiler && warehouse.warehouse_type === 'venta') {
                rowErrors.push(`Bodega P no permite alquiler`);
                validWarehouseId = '';
            }
            if (!isAlquiler && warehouse.warehouse_type === 'alquiler') {
                rowErrors.push(`Bodega P no permite venta`);
                validWarehouseId = '';
            }
        }

        let validAuxWarehouseId = auxWarehouseId;
        if (!auxWarehouse && auxWarehouseId) {
            rowErrors.push(`Bodega A "${auxWarehouseId}" no existe`);
            validAuxWarehouseId = '';
        } else if (auxWarehouse) {
            if (isAlquiler && auxWarehouse.warehouse_type === 'venta') {
                rowErrors.push(`Bodega A no permite alquiler`);
                validAuxWarehouseId = '';
            }
            if (!isAlquiler && auxWarehouse.warehouse_type === 'alquiler') {
                rowErrors.push(`Bodega A no permite venta`);
                validAuxWarehouseId = '';
            }
        }

        const productData = {
            sku,
            name,
            description: desc,
            specs: specs || null,
            cost: rawCostCop > 0 ? rawCostCop : null,
            profit_percentage: profitPctCalculated > 0 ? profitPctCalculated : null,
            price_usd: rawCostUsd > 0 ? rawCostUsd : null,
            original_price: valVenta > 0 ? valVenta : (rawCostCop > 0 ? rawCostCop : 0),
            price: valVenta > 0 ? valVenta : (rawCostCop > 0 ? rawCostCop : 0),
            price_with_iva: valIvaPlus > 0 ? valIvaPlus : null,
            product_type: isAlquiler ? 'alquiler' : 'venta',
            rental_price: isAlquiler && rentalPrice > 0 ? rentalPrice : null,
            includes_iva: incluyeIva,
            stock_quantity: totalStock,
            main_warehouse_stock: mainStock,
            auxiliary_warehouse_stock: auxStock,
            warehouse_id: validWarehouseId || null,
            auxiliary_warehouse_id: validAuxWarehouseId || null,
            brand_id: brand ? brand.id : null,
            category_id: category ? category.id : null,
            status: 'Archivado', // Always Inactivo from bulk import due to missing images
            last_trm_sync: rawCostUsd > 0 ? new Date().toISOString() : null,
            _incomplete: true, // Always incomplete because of mandatory images
            _errorFields: rowErrors,
            _brandName: brand?.name || 'ID ' + brandId || 'N/A',
            _categoryName: category?.name || 'ID ' + catId || 'N/A',
            _warehouseName: warehouse?.name || 'Bodega ' + warehouseId || 'N/A'
        };

        if (rowErrors.length > 0) {
            errors.push({ sku, name, fields: rowErrors, data: productData });
        }
        processed.push(productData);
    }

    setImportErrors(errors);
    setProcessedBulkData(processed);
    setIsProcessingImport(false);
    setIsShowImportPreview(true);
  };
  const finalizeImport = async (data: any[]) => {
    setIsSubmitting(true);
    try {
        const { error } = await supabase
            .from('products')
            .upsert(
              data.map(({_incomplete, _errorFields, _brandName, _categoryName, _warehouseName, ...rest}) => rest),
              { onConflict: 'sku' }
            );
        if (error) throw error;
        
        // Removed browser alert as requested
        // Refresh products
        const { data: refreshed } = await supabase.from('products').select('*, brands(name)').order('created_at', { ascending: false });
        if (refreshed) setProducts(refreshed as Product[]);
        
        setIsShowImportPreview(false);
        setIsBulkImportModalOpen(false);
    } catch (err: any) {
        alert(`Error al importar: ${err.message}`);
    } finally {
        setIsSubmitting(false);
    }
  };

  const getStatusInfo = (status: string) => { switch (status) { case 'Activo': return { color: 'emerald', label: 'Activo' }; case 'Inactivo': case 'Archivado': return { color: 'slate', label: 'Inactivo' }; default: return { color: 'slate', label: status || 'Desconocido' }; } };
  const getStockInfo = (stock: number) => { if (stock === 0) return { color: 'red', unit: 'sin stock' }; if (stock > 0 && stock <= 10) return { color: 'amber', unit: 'crítico' }; return { color: 'slate', unit: 'unidades' }; };
  const statuses = ['Activo', 'Inactivo'];
  const startItem = filteredProducts.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, filteredProducts.length);

  const getPaginationPages = (current: number, total: number): (number | string)[] => {
    if (total <= 5) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    if (current <= 3) {
      return [1, 2, 3, '...', total];
    }
    if (current >= total - 2) {
      return [1, '...', total - 2, total - 1, total];
    }
    return [1, '...', current - 1, current, current + 1, '...', total];
  };

  return (
    <>
      <div className="flex-1 overflow-y-auto custom-scrollbar bg-slate-50">
      <header className="bg-white border-b border-slate-200 px-8 py-6 relative z-30 space-y-6">
        {/* Title and Management Actions */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-black text-slate-900 font-display tracking-tight">Gestión de Productos</h2>
            <p className="text-slate-500 text-sm font-medium">Administra tu inventario de radios y repuestos.</p>
          </div>
          
          <div className="hidden lg:flex items-center gap-3">
            {(trm || loadingTrm) && (
              <div className="hidden sm:flex items-center gap-2 px-4 py-2 bg-emerald-50 border border-emerald-100 rounded-2xl text-emerald-700" title="USD TRM Oficial">
                <span className="material-symbols-outlined text-[18px]">payments</span>
                <span className="text-xs font-bold font-mono">
                  {loadingTrm ? '...' : `USD: $${formatCurrency(trm!)}`}
                </span>
              </div>
            )}

            {currentUserProfile?.role === 'Admin' && (
              <>
                {/* Dropdown de Carga Masiva */}
                <div className="relative" ref={cargaMasivaRef}>
                  <button
                    onClick={() => setIsCargaMasivaDropdownOpen(!isCargaMasivaDropdownOpen)}
                    className="flex items-center justify-center gap-2 bg-white border border-slate-200 text-slate-700 px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm active:scale-95 hover:bg-slate-50"
                  >
                    <span className="material-symbols-outlined text-[20px]">cloud_upload</span>
                    Importar
                    <span className={`material-symbols-outlined text-[18px] transition-transform ${isCargaMasivaDropdownOpen ? 'rotate-180' : ''}`}>keyboard_arrow_down</span>
                  </button>

                  {isCargaMasivaDropdownOpen && (
                    <div className="absolute right-0 mt-2 w-48 bg-white rounded-2xl shadow-xl border border-slate-100 py-2 z-50 animate-in fade-in zoom-in-95 duration-200 origin-top-right">
                      <button 
                        onClick={() => {
                          handleDownloadTemplate();
                          setIsCargaMasivaDropdownOpen(false);
                        }}
                        className="w-full text-left px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 flex items-center gap-2"
                      >
                        <span className="material-symbols-outlined text-[18px]">download</span>
                        Descargar Plantilla
                      </button>
                      <button 
                        onClick={() => {
                          handleExport();
                          setIsCargaMasivaDropdownOpen(false);
                        }}
                        className="w-full text-left px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 flex items-center gap-2"
                      >
                        <span className="material-symbols-outlined text-[18px]">ios_share</span>
                        Exportar Listado
                      </button>
                      <div className="px-4 py-2 border-t border-slate-50 mt-1">
                        <label className="w-full block bg-slate-50 hover:bg-slate-100 text-slate-600 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer text-center">
                          <span className="material-symbols-outlined text-[18px] mb-1 block text-primary">file_upload</span>
                          Cargar Archivo
                          <input type="file" accept=".xlsx, .xls" onChange={handleBulkImport} className="hidden" />
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                <button 
                  onClick={handleOpenCreateModal}
                  className="flex items-center justify-center gap-2 bg-primary text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm active:scale-95 hover:bg-primary-dark shadow-primary/20 shrink-0"
                >
                  <span className="material-symbols-outlined text-[20px]">add</span>
                  Nuevo Producto
                </button>
              </>
            )}
          </div>
        </div>

        {/* Mobile Filter Toggle */}
        <div className="lg:hidden mt-4 flex items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-slate-400">filter_list</span>
            <span className="text-sm font-bold text-slate-700">Filtros</span>
          </div>
          <button 
            onClick={() => setIsFiltersVisible(!isFiltersVisible)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg font-bold text-xs transition-all ${
              isFiltersVisible ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'bg-white text-slate-600 border border-slate-200'
            }`}
          >
            {isFiltersVisible ? 'Ocultar' : 'Mostrar'}
            <span className="material-symbols-outlined text-[18px]">{isFiltersVisible ? 'expand_less' : 'expand_more'}</span>
          </button>
        </div>

        {/* Search and Filters Bar */}
        <div className={`${isFiltersVisible ? 'flex flex-col' : 'hidden lg:flex'} lg:flex-row items-center justify-between gap-4 mt-6 animate-in slide-in-from-top-2 duration-200`}>
          <div className="relative w-full lg:max-w-md">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <span className="material-symbols-outlined text-slate-400 text-[20px]">search</span>
            </div>
            <input 
              value={searchTerm} 
              onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); }} 
              className="block w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all text-sm font-display shadow-[0_4px_12px_rgba(0,0,0,0.15)] outline-none" 
              placeholder="Buscar por nombre, marca, categoría, sku..." 
              type="text" 
            />
          </div>
          <div className="flex flex-wrap gap-3 w-full lg:w-auto">
            <div className="relative" ref={filtersRef}>
              <button 
                onClick={() => setIsFiltersDropdownOpen(prev => !prev)} 
                className="group w-full flex items-center justify-between gap-2 px-4 py-2.5 rounded-lg bg-white border border-slate-200 hover:border-primary transition-all shadow-[0_2px_4px_rgba(0,0,0,0.05)] font-display"
              >
                <span className="material-symbols-outlined text-[20px] text-slate-500">tune</span>
                <span className="text-sm font-medium text-slate-900">Filtros Avanzados</span>
                <span className="material-symbols-outlined text-slate-400 group-hover:text-primary text-[20px] transition-transform">expand_more</span>
              </button>
              {isFiltersDropdownOpen && (
                <div className="absolute right-0 mt-2 w-72 origin-top-right rounded-xl bg-white shadow-xl ring-1 ring-black ring-opacity-5 focus:outline-none z-50 border border-slate-100 p-4 space-y-4">
                  
                  {/* Categoría */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Categoría</label>
                    <select 
                      value={selectedCategoryFilter} 
                      onChange={e => { setSelectedCategoryFilter(e.target.value); setCurrentPage(1); }}
                      className="block w-full rounded-lg border-slate-200 px-3 py-2 text-sm text-slate-700 focus:ring-primary focus:border-primary"
                    >
                      <option value="all">Todas</option>
                      {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
                    </select>
                  </div>

                  {/* Estado */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Estado</label>
                    <select 
                      value={selectedStatusFilter} 
                      onChange={e => { setSelectedStatusFilter(e.target.value); setCurrentPage(1); }}
                      className="block w-full rounded-lg border-slate-200 px-3 py-2 text-sm text-slate-700 focus:ring-primary focus:border-primary"
                    >
                      <option value="all">Todos</option>
                      {statuses.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>

                  {/* Tipo de Bodega (Tipo de Producto) */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Tipo de Producto / Bodega</label>
                    <select 
                      value={selectedWarehouseTypeFilter} 
                      onChange={e => { setSelectedWarehouseTypeFilter(e.target.value); setCurrentPage(1); }}
                      className="block w-full rounded-lg border-slate-200 px-3 py-2 text-sm text-slate-700 focus:ring-primary focus:border-primary"
                    >
                      <option value="all">Todos</option>
                      <option value="venta">Venta</option>
                      <option value="alquiler">Alquiler</option>
                    </select>
                  </div>

                  {/* Nombre de Bodega */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Bodega (Nombre)</label>
                    <select 
                      value={selectedWarehouseFilter} 
                      onChange={e => { setSelectedWarehouseFilter(e.target.value); setCurrentPage(1); }}
                      className="block w-full rounded-lg border-slate-200 px-3 py-2 text-sm text-slate-700 focus:ring-primary focus:border-primary"
                    >
                      <option value="all">Todas</option>
                      {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                  </div>

                  <div className="pt-2">
                    <button 
                      onClick={() => {
                        setSelectedCategoryFilter('all');
                        setSelectedStatusFilter('all');
                        setSelectedWarehouseTypeFilter('all');
                        setSelectedWarehouseFilter('all');
                        setCurrentPage(1);
                      }}
                      className="w-full py-2 text-xs font-bold text-slate-500 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                      Limpiar Filtros
                    </button>
                  </div>

                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="p-8 pt-4">
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20 bg-slate-50">
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider relative z-30">
                    <div className="flex items-center gap-2" ref={columnDropdownRef}>
                      <button 
                        onClick={() => setIsColumnDropdownOpen(!isColumnDropdownOpen)}
                        className="p-1 rounded hover:bg-slate-200 transition-colors bg-white shadow-sm border border-slate-200"
                        title="Configurar columnas"
                      >
                        <span className="material-symbols-outlined text-[16px]">view_column</span>
                      </button>
                      <span>Producto</span>
                      {isColumnDropdownOpen && (
                        <div className="absolute left-6 top-full mt-2 w-48 bg-white rounded-xl shadow-xl border border-slate-100 p-2 z-50 text-left font-normal normal-case">
                          <div className="text-xs font-bold text-slate-400 uppercase mb-2 px-2">Columnas Visibles</div>
                          <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                            <input type="checkbox" checked={visibleColumns.type} onChange={() => setVisibleColumns(p => ({...p, type: !p.type}))} className="rounded border-slate-300 text-primary focus:ring-primary" />
                            <span className="text-sm text-slate-700">Tipo</span>
                          </label>
                          <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                            <input type="checkbox" checked={visibleColumns.category} onChange={() => setVisibleColumns(p => ({...p, category: !p.category}))} className="rounded border-slate-300 text-primary focus:ring-primary" />
                            <span className="text-sm text-slate-700">Categoría</span>
                          </label>
                          <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                            <input type="checkbox" checked={visibleColumns.sku} onChange={() => setVisibleColumns(p => ({...p, sku: !p.sku}))} className="rounded border-slate-300 text-primary focus:ring-primary" />
                            <span className="text-sm text-slate-700">SKU</span>
                          </label>
                          <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                            <input type="checkbox" checked={visibleColumns.price} onChange={() => setVisibleColumns(p => ({...p, price: !p.price}))} className="rounded border-slate-300 text-primary focus:ring-primary" />
                            <span className="text-sm text-slate-700">Venta / +IVA</span>
                          </label>
                          <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                            <input type="checkbox" checked={visibleColumns.mainWarehouse} onChange={() => setVisibleColumns(p => ({...p, mainWarehouse: !p.mainWarehouse}))} className="rounded border-slate-300 text-primary focus:ring-primary" />
                            <span className="text-sm text-slate-700">Bodega Principal</span>
                          </label>
                          <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                            <input type="checkbox" checked={visibleColumns.auxWarehouse} onChange={() => setVisibleColumns(p => ({...p, auxWarehouse: !p.auxWarehouse}))} className="rounded border-slate-300 text-primary focus:ring-primary" />
                            <span className="text-sm text-slate-700">Bodega Auxiliar</span>
                          </label>
                          <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                            <input type="checkbox" checked={visibleColumns.stock} onChange={() => setVisibleColumns(p => ({...p, stock: !p.stock}))} className="rounded border-slate-300 text-primary focus:ring-primary" />
                            <span className="text-sm text-slate-700">Stock Total</span>
                          </label>
                          <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded cursor-pointer">
                            <input type="checkbox" checked={visibleColumns.status} onChange={() => setVisibleColumns(p => ({...p, status: !p.status}))} className="rounded border-slate-300 text-primary focus:ring-primary" />
                            <span className="text-sm text-slate-700">Estado</span>
                          </label>
                        </div>
                      )}
                    </div>
                  </th>
                  {visibleColumns.type && <th className="hidden lg:table-cell px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Tipo</th>}
                  {visibleColumns.category && <th className="hidden lg:table-cell px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Categoría</th>}
                  {visibleColumns.sku && <th className="hidden sm:table-cell px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">SKU</th>}
                  {visibleColumns.price && <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">Venta / +IVA</th>}
                  {visibleColumns.mainWarehouse && <th className="hidden md:table-cell px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-center">Bodega P.</th>}
                  {visibleColumns.auxWarehouse && <th className="hidden xl:table-cell px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-center">Bodega A.</th>}
                  {visibleColumns.stock && <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-center">Stock</th>}
                  {visibleColumns.status && <th className="hidden md:table-cell px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Estado</th>}
                  <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (<tr><td colSpan={10} className="text-center p-8 text-slate-500">Cargando...</td></tr>) : error ? (<tr><td colSpan={10} className="text-center p-8 text-red-600 bg-red-50">{error}</td></tr>) : paginatedProducts.length > 0 ? (paginatedProducts.map((p) => {
                  const statusInfo = getStatusInfo(p.status); const stockInfo = getStockInfo(p.stock_quantity);
                  const isOffer = p.original_price && p.original_price > 0 && Number(p.price) < Number(p.original_price);
                  const urls = parseImageUrls(p.image_urls);
                  const imgUrl = urls.length > 0 ? urls[0] : null;
                  const isIncomplete = !p.sku || !p.description || !p.brand_id || !p.category_id || urls.length === 0;
                  return (<tr key={p.id} className={`hover:bg-slate-50 transition-colors group ${isIncomplete ? 'bg-red-50 border-l-4 border-l-red-500' : ''}`}>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-4">
                            <div className="size-12 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0 border border-slate-200 overflow-hidden relative">
                              {imgUrl ? (
                                <Image src={imgUrl} alt={p.name} fill sizes="48px" className="object-cover" />
                              ) : (
                                <span className="material-symbols-outlined text-slate-400">photo_camera</span>
                              )}
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-slate-900 group-hover:text-primary transition-colors">
                                  {p.name.length > 15 ? `${p.name.substring(0, 15)}...` : p.name}
                                </p>
                                <p className="text-xs text-slate-500">{p.brands?.name || 'Sin marca'}</p>
                            </div>
                        </div>
                      </td>
                      {visibleColumns.type && (
                      <td className="hidden lg:table-cell px-6 py-4 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${p.product_type === 'alquiler' ? 'bg-violet-100 text-violet-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {p.product_type === 'alquiler' ? 'ALQUILER' : 'VENTA'}
                        </span>
                      </td>
                      )}
                      {visibleColumns.category && (
                      <td className="hidden lg:table-cell px-6 py-4 whitespace-nowrap">
                        <span className="text-sm text-slate-700" title={categories.find(c => c.id === p.category_id)?.name || 'Sin categoría'}>
                          {(categories.find(c => c.id === p.category_id)?.name || 'Sin categoría').length > 15 
                            ? `${(categories.find(c => c.id === p.category_id)?.name || 'Sin categoría').substring(0, 15)}...` 
                            : (categories.find(c => c.id === p.category_id)?.name || 'Sin categoría')}
                        </span>
                      </td>
                      )}
                      {visibleColumns.sku && (
                      <td className="hidden sm:table-cell px-6 py-4 whitespace-nowrap"><span className="text-sm font-mono text-slate-600">{p.sku || 'N/A'}</span></td>
                      )}
                      {visibleColumns.price && (
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <div className="flex flex-col items-end">
                          <div className="flex items-center gap-1.5">
                            <span className="hidden sm:inline text-[10px] font-bold text-slate-400 uppercase">Venta:</span>
                            <span className="text-sm font-bold text-slate-900 font-mono">${formatCurrency(p.original_price || p.price)}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="hidden sm:inline text-[10px] font-bold text-primary/70 uppercase">+IVA:</span>
                            <span className="text-sm font-black text-primary font-mono">${formatCurrency(p.price_with_iva || 0)}</span>
                          </div>
                        </div>
                      </td>
                      )}
                      {visibleColumns.mainWarehouse && (
                      <td className="hidden md:table-cell px-6 py-4 whitespace-nowrap text-center">
                        <div className="flex flex-col items-center">
                          <span className="text-xs font-bold text-primary bg-primary/5 px-2 py-1 rounded-md">
                            {warehouses.find(w => w.id === p.warehouse_id)?.name || 'No asignada'}
                          </span>
                        </div>
                      </td>
                      )}
                      {visibleColumns.auxWarehouse && (
                      <td className="hidden xl:table-cell px-6 py-4 whitespace-nowrap text-center">
                        <div className="flex flex-col items-center">
                          <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2 py-1 rounded-md">
                            {warehouses.find(w => w.id === p.auxiliary_warehouse_id)?.name || 'Ninguna'}
                          </span>
                        </div>
                      </td>
                      )}
                      {visibleColumns.stock && (
                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <div className="flex flex-col items-center">
                          <span className={`text-sm font-bold text-${stockInfo.color}-600`}>
                            {p.stock_quantity}
                          </span>
                        </div>
                      </td>
                      )}
                      {visibleColumns.status && (
                      <td className="hidden md:table-cell px-6 py-4 whitespace-nowrap">
                        <span className={`text-xs font-medium ${p.status === 'Activo' ? 'text-emerald-600' : 'text-slate-500'}`}>
                          {p.status}
                        </span>
                      </td>
                      )}
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button onClick={() => handleOpenEditModal(p)} className="p-2 text-slate-400 hover:text-primary hover:bg-primary/10 rounded-lg transition-colors">
                            <span className="material-symbols-outlined text-[20px]">edit</span>
                          </button>
                          <button onClick={() => openDeleteModal(p)} className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors">
                            <span className="material-symbols-outlined text-[20px]">delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>);
                })) : (<tr><td colSpan={10} className="text-center p-8 text-slate-500">No se encontraron productos.</td></tr>)
              }
            </tbody>
          </table>
        </div>
          <div className="bg-white px-4 py-3 flex items-center justify-between border-t border-slate-200 sm:px-6">
            <div className="flex-1 flex justify-between sm:hidden"><button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50">Anterior</button><button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages || totalPages === 0} className="ml-3 relative inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50">Siguiente</button></div>
            <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
              <div><p className="text-sm text-slate-700">Mostrando <span className="font-medium">{filteredProducts.length > 0 ? startItem : 0}</span> a <span className="font-medium">{endItem}</span> de <span className="font-medium">{filteredProducts.length}</span> resultados</p></div>
              {totalPages > 1 && (
                <div>
                  <nav className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px" aria-label="Pagination">
                    <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="relative inline-flex items-center px-2 py-2 rounded-l-md border border-slate-300 bg-white text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50">
                      <span className="material-symbols-outlined text-[20px]">chevron_left</span>
                    </button>
                    {getPaginationPages(currentPage, totalPages).map((page, idx) =>
                      page === '...' ? (
                        <span
                          key={`product-ellipsis-${idx}`}
                          className="relative inline-flex items-center px-3 py-2 border border-slate-300 bg-white text-sm font-medium text-slate-400 select-none font-display"
                        >
                          ...
                        </span>
                      ) : (
                        <button
                          key={page}
                          onClick={() => setCurrentPage(page as number)}
                          aria-current={currentPage === page ? 'page' : undefined}
                          className={`${
                            currentPage === page
                              ? 'z-10 bg-primary/10 border-primary text-primary'
                              : 'bg-white border-slate-300 text-slate-500 hover:bg-slate-50'
                          } relative inline-flex items-center px-4 py-2 border text-sm font-medium transition-colors font-display`}
                        >
                          {page}
                        </button>
                      )
                    )}
                    <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="relative inline-flex items-center px-2 py-2 rounded-r-md border border-slate-300 bg-white text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50">
                      <span className="material-symbols-outlined text-[20px]">chevron_right</span>
                    </button>
                  </nav>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      
      {isProductModalOpen && (<div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true"><div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col" style={{ maxHeight: '88dvh' }}><div className="p-5 sm:p-6 border-b border-slate-200 flex justify-between items-center shrink-0"><h2 className="text-xl font-bold text-slate-900">{productToEdit ? 'Editar Producto' : 'Crear Nuevo Producto'}</h2><button onClick={handleCloseModal} className="p-2 rounded-full hover:bg-slate-100 text-slate-400"><span className="material-symbols-outlined">close</span></button></div>
        <form id="product-form" onSubmit={handleFormSubmit} className="flex-1 overflow-y-auto custom-scrollbar p-5 sm:p-8 space-y-6" style={{ minHeight: 0, WebkitOverflowScrolling: 'touch' }}>
          
          {formError && (
            <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-lg text-sm flex items-start gap-2 animate-pulse">
                <span className="material-symbols-outlined text-[18px] mt-0.5">error</span>
                <span>{formError}</span>
            </div>
          )}

          {/* 1. Marca y Categoría */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Marca <span className="text-red-500">*</span></label><select name="brand_id" value={productForm.brand_id} onChange={handleFormChange} required className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm"><option value="" disabled>Seleccionar...</option>{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Categoría <span className="text-red-500">*</span></label><select name="category_id" value={productForm.category_id} onChange={handleFormChange} required className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm"><option value="" disabled>Seleccionar...</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          </div>

          {/* 2. SKU y Nombre */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div><label className="block text-sm font-medium text-slate-700 mb-2">SKU <span className="text-red-500">*</span></label><input type="text" name="sku" value={productForm.sku} onChange={handleFormChange} required className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm" /></div>
            <div><label className="block text-sm font-medium text-slate-700 mb-2">Nombre <span className="text-red-500">*</span></label><input type="text" name="name" value={productForm.name} onChange={handleFormChange} required className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm" /></div>
          </div>

          {/* 3. Descripción */}
          <div><label className="block text-sm font-medium text-slate-700 mb-2">Descripción <span className="text-red-500">*</span></label><textarea name="description" value={productForm.description} onChange={handleFormChange} required rows={3} className="block w-full rounded-lg border-slate-600 px-4 py-2 bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm"></textarea><p className="text-[9px] text-slate-400 mt-1 flex items-center gap-1"><span className="material-symbols-outlined text-[12px]">format_bold</span> Usa <code className="bg-slate-100 px-1 rounded text-[9px] font-mono">**texto**</code> para <strong>negrilla</strong> en la vista del producto</p></div>

          {/* 4. Especificaciones Técnicas */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">Especificaciones Técnicas</label>
            <textarea name="specs" value={productForm.specs} onChange={handleFormChange} rows={3} placeholder="Ingrese las especificaciones técnicas..." className="block w-full rounded-lg border-slate-600 px-4 py-2 bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm"></textarea>
          </div>

          {/* Ficha Técnica (Documento) */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">Carga de especificaciones técnicas</label>
            <div className="flex items-center gap-4">
              {(techSpecFile || existingTechSpecUrl) ? (
                <div className="flex items-center justify-between w-full p-3 border border-slate-200 rounded-lg bg-slate-50 relative group">
                   <div className="flex items-center gap-3 overflow-hidden">
                      <div className="size-10 rounded-lg bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                         <span className="material-symbols-outlined text-2xl">description</span>
                      </div>
                      <div className="min-w-0">
                         <p className="text-sm font-bold text-slate-900 truncate">
                             {techSpecFile ? techSpecFile.name : 'Documento_Técnico_Actual'}
                         </p>
                         <p className="text-xs text-slate-500">
                             {techSpecFile ? `${(techSpecFile.size / 1024 / 1024).toFixed(2)} MB` : 'Archivo guardado previamente'}
                         </p>
                      </div>
                   </div>
                   <button 
                      type="button" 
                      onClick={handleRemoveTechSpec}
                      className="text-slate-400 hover:text-red-500 transition-colors p-2"
                      title="Eliminar archivo"
                   >
                     <span className="material-symbols-outlined text-xl">delete</span>
                   </button>
                   {!techSpecFile && existingTechSpecUrl && (
                      <a href={existingTechSpecUrl} target="_blank" rel="noreferrer" className="absolute top-1 right-12 text-primary hover:text-primary-dark p-2" title="Descargar/Ver archivo">
                          <span className="material-symbols-outlined text-xl">download</span>
                      </a>
                   )}
                </div>
              ) : (
                <label className="flex items-center justify-center gap-3 px-4 py-4 bg-slate-50 border-2 border-slate-200 border-dashed rounded-lg cursor-pointer hover:bg-slate-100 hover:border-primary transition-all w-full">
                  <span className="material-symbols-outlined text-slate-400 text-2xl">upload_file</span>
                  <div className="flex flex-col">
                      <span className="text-sm text-slate-700 font-bold">Seleccionar archivo...</span>
                      <span className="text-[11px] text-slate-500 font-medium">o arrastra y suelta aquí</span>
                  </div>
                  <input type="file" className="sr-only" onChange={handleTechSpecChange} accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,application/pdf,image/png,image/jpeg,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
                </label>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              <span className="font-bold">Formatos permitidos:</span> PDF, PNG, JPG, DOCX, XLSX. <span className="font-bold">Máximo:</span> 10MB.
            </p>
          </div>

          {/* 5. Estado y Ubicación */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Estado</label>
              <div className="flex items-center gap-3 h-[38px]">
                <button
                  type="button"
                  onClick={() => setProductForm(prev => ({ ...prev, status: prev.status === 'Activo' ? 'Archivado' : 'Activo' }))}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${productForm.status === 'Activo' ? 'bg-primary' : 'bg-slate-200'}`}
                >
                  <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${productForm.status === 'Activo' ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
                <span className={`text-sm font-medium ${productForm.status === 'Activo' ? 'text-emerald-600' : 'text-slate-500'}`}>
                  {productForm.status}
                </span>
              </div>
            </div>
            <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Stock Total (Calculado)</label>
                <div className="px-4 py-[10.5px] bg-slate-100 rounded-lg border border-slate-200 text-slate-500 font-bold text-sm">
                    {(parseInt(productForm.main_warehouse_stock || '0') + parseInt(productForm.auxiliary_warehouse_stock || '0')).toString()} unidades
                </div>
            </div>
          </div>

          {/* 5b. Tipo de Producto */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">Tipo de Producto <span className="text-red-500">*</span></label>
            <select 
              name="product_type" 
              value={productForm.product_type} 
              onChange={(e) => {
                const newType = e.target.value;
                setProductForm(prev => ({
                  ...prev, 
                  product_type: newType,
                  // Reset pricing fields when switching type
                  ...(newType === 'alquiler' ? { cost: '', profit_percentage: '', original_price: '', price_usd: '', price_with_iva: '' } : { rental_price: '', includes_iva: false }),
                  // Reset warehouse selection since filtered list changes
                  warehouse_id: '',
                  auxiliary_warehouse_id: '',
                }));
              }}
              className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm"
            >
              <option value="venta">Venta</option>
              <option value="alquiler">Alquiler</option>
            </select>
          </div>

          {/* 6. Bodegas y Stocks Individuales */}
          <div className="space-y-4 bg-slate-50 p-4 rounded-xl border border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2 flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px]">inventory</span>
                Distribución de Stock
            </h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-2">Bodega Principal <span className="text-red-500">*</span></label>
                        <select 
                            name="warehouse_id" 
                            value={productForm.warehouse_id} 
                            onChange={handleFormChange} 
                            required 
                            className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm"
                        >
                            <option value="">Seleccionar...</option>
                            {warehouses
                              .filter(w => {
                                if (productForm.product_type === 'alquiler') return w.warehouse_type === 'alquiler' || w.warehouse_type === 'ambos';
                                return w.warehouse_type === 'venta' || w.warehouse_type === 'ambos' || !w.warehouse_type;
                              })
                              .map(w => <option key={w.id} value={w.id}>{w.name} ({w.id})</option>)}
                        </select>
                    </div>
                    {productForm.warehouse_id && (
                        <div className="animate-in slide-in-from-top-2 duration-300">
                            <label className="block text-sm font-medium text-primary mb-2 italic">Stock en Bodega Principal *</label>
                            <input 
                                type="number" 
                                name="main_warehouse_stock" 
                                value={productForm.main_warehouse_stock} 
                                onChange={handleFormChange} 
                                placeholder="0"
                                required
                                className="block w-full rounded-lg border-primary/30 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm font-bold" 
                            />
                        </div>
                    )}
                </div>

                <div className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-2">Bodega Auxiliar</label>
                        <select 
                            name="auxiliary_warehouse_id" 
                            value={productForm.auxiliary_warehouse_id} 
                            onChange={handleFormChange} 
                            className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm"
                        >
                            <option value="">Ninguna</option>
                            {warehouses
                              .filter(w => {
                                if (productForm.product_type === 'alquiler') return w.warehouse_type === 'alquiler' || w.warehouse_type === 'ambos';
                                return w.warehouse_type === 'venta' || w.warehouse_type === 'ambos' || !w.warehouse_type;
                              })
                              .map(w => <option key={w.id} value={w.id}>{w.name} ({w.id})</option>)}
                        </select>
                    </div>
                    {productForm.auxiliary_warehouse_id && (
                        <div className="animate-in slide-in-from-top-2 duration-300">
                            <label className="block text-sm font-medium text-slate-700 mb-2 italic">Stock en Bodega Auxiliar</label>
                            <input 
                                type="number" 
                                name="auxiliary_warehouse_stock" 
                                value={productForm.auxiliary_warehouse_stock} 
                                onChange={handleFormChange} 
                                placeholder="0"
                                className="block w-full rounded-lg border-slate-300 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm" 
                            />
                        </div>
                    )}
                </div>
            </div>
          </div>

          {/* Bloque de Precios */}
          {productForm.product_type === 'alquiler' ? (
            /* === PRECIOS DE ALQUILER === */
            <div className="bg-violet-50/50 p-6 rounded-2xl border border-violet-100 space-y-6">
              <h3 className="text-sm font-bold text-violet-900 flex items-center gap-2 border-b border-violet-100 pb-2">
                <span className="material-symbols-outlined text-[20px]">real_estate_agent</span>
                Gestión de Precios de Alquiler
              </h3>
              
              <div>
                <label className="block text-xs font-bold text-violet-800 mb-2 uppercase tracking-tight">Valor del producto en alquiler <span className="text-red-500">*</span></label>
                <input 
                  type="number" 
                  name="rental_price" 
                  value={productForm.rental_price} 
                  onChange={(e) => {
                    const val = e.target.value;
                    setProductForm(prev => ({ ...prev, rental_price: val }));
                  }}
                  required 
                  placeholder="0" 
                  className="block w-full rounded-lg border-violet-200 px-4 py-2.5 bg-white text-slate-900 shadow-sm focus:border-violet-500 focus:ring-violet-500 sm:text-sm font-bold" 
                />
              </div>

              <div className="flex items-center gap-3">
                <input 
                  id="includes-iva" 
                  type="checkbox" 
                  checked={!!productForm.includes_iva} 
                  onChange={e => setProductForm(prev => ({ ...prev, includes_iva: e.target.checked }))}
                  className="h-4 w-4 rounded border-violet-300 text-violet-600 focus:ring-violet-500"
                />
                <label htmlFor="includes-iva" className="text-sm font-medium text-violet-800">¿Incluye IVA?</label>
              </div>

              {productForm.includes_iva && (
                <div className="animate-in slide-in-from-top-2 duration-300">
                  <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-tight">Valor Final + IVA (19%) - Lectura</label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-3 flex items-center text-slate-400 font-bold">$</span>
                    <input 
                      type="number" 
                      value={productForm.rental_price ? Math.round(parseFloat(productForm.rental_price as string) * 1.19) : ''} 
                      readOnly 
                      className="block w-full rounded-lg border-slate-200 pl-8 pr-4 py-2.5 bg-slate-100 text-slate-500 shadow-inner sm:text-sm font-mono cursor-not-allowed" 
                    />
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* === PRECIOS DE VENTA (original) === */
            <div className="bg-blue-50/50 p-6 rounded-2xl border border-blue-100 space-y-6">
              <h3 className="text-sm font-bold text-blue-900 flex items-center gap-2 border-b border-blue-100 pb-2">
                <span className="material-symbols-outlined text-[20px]">payments</span>
                Gestión de Costos y Precios
              </h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-blue-800 mb-2 uppercase tracking-tight">Costo de Compra (COP) <span className="text-red-500">*</span></label>
                <input type="number" name="cost" value={productForm.cost} onChange={(e) => {
                  const val = e.target.value;
                  setProductForm(prev => {
                      const newState = { ...prev, cost: val };
                      if (val && prev.profit_percentage) {
                          const venta = Math.round(parseFloat(val) * (1 + parseFloat(prev.profit_percentage) / 100));
                          newState.original_price = venta.toString();
                          newState.price_with_iva = roundIvaPrice(Math.round(venta * 1.19)).toString();
                      }
                      return newState;
                  });
                }} 
                onBlur={(e) => harmonizePrice('cost', e.target.value)}
                required placeholder="0" className="block w-full rounded-lg border-blue-200 px-4 py-2.5 bg-white text-slate-900 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm font-bold" />
              </div>
              <div>
                <label className="block text-xs font-bold text-blue-800 mb-2 uppercase tracking-tight">Costo USD (Auto-conversión)</label>
                <input type="number" name="price_usd" value={productForm.price_usd} onChange={(e) => {
                  const val = e.target.value;
                    setProductForm(prev => {
                      const newState = { ...prev, price_usd: val };
                      if (val && trm) {
                        const convertedCost = Math.round(parseFloat(val) * trm);
                        newState.cost = convertedCost.toString();
                        // Cascade to sale price (preview)
                        if (prev.profit_percentage) {
                          const venta = Math.round(convertedCost * (1 + parseFloat(prev.profit_percentage) / 100));
                          newState.original_price = venta.toString();
                          newState.price_with_iva = roundIvaPrice(Math.round(venta * 1.19)).toString();
                        }
                      }
                      return newState;
                    });
                }} 
                onBlur={(e) => {
                  if (e.target.value && trm) {
                    const convertedCost = Math.round(parseFloat(e.target.value) * trm);
                    harmonizePrice('cost', convertedCost.toString());
                  }
                }}
                placeholder="0.00" className="block w-full rounded-lg border-emerald-200 px-4 py-2.5 bg-emerald-50/30 text-emerald-900 shadow-sm focus:border-emerald-500 focus:ring-emerald-500 sm:text-sm font-bold" step="0.01" />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-bold text-blue-800 mb-2 uppercase tracking-tight">Margen Ganancia (%)</label>
                <div className="relative">
                  <input type="number" name="profit_percentage" value={productForm.profit_percentage} onChange={(e) => {
                    const val = e.target.value;
                    setProductForm(prev => {
                        const newState = { ...prev, profit_percentage: val };
                        if (val && prev.cost) {
                            const venta = Math.round(parseFloat(prev.cost) * (1 + parseFloat(val) / 100));
                            newState.original_price = venta.toString();
                            newState.price_with_iva = roundIvaPrice(Math.round(venta * 1.19)).toString();
                        }
                        return newState;
                    });
                  }} 
                  onBlur={(e) => harmonizePrice('profit_percentage', e.target.value)}
                  placeholder="Ej: 20" className="block w-full rounded-lg border-blue-200 px-4 py-2.5 bg-white text-slate-900 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm pr-10 font-bold" />
                  <span className="absolute inset-y-0 right-3 flex items-center text-blue-400 font-bold">%</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-blue-800 mb-2 uppercase tracking-tight">Valor Venta (COP)</label>
                <input type="number" name="original_price" value={productForm.original_price} onChange={(e) => {
                  const val = e.target.value;
                    setProductForm(prev => {
                      const newState = { ...prev, original_price: val };
                      if (val) {
                        const ventaNum = parseFloat(val);
                        newState.price_with_iva = roundIvaPrice(Math.round(ventaNum * 1.19)).toString();
                        
                        // Bidirectional: Recalculate profit percentage
                        if (prev.cost && parseFloat(prev.cost) > 0) {
                          const costNum = parseFloat(prev.cost);
                          const gainPct = ((ventaNum / costNum) - 1) * 100;
                          newState.profit_percentage = gainPct.toFixed(2);
                        }

                        // Sync Offer if active
                        if (isOfferActive && prev.price) {
                          const offerPrice = parseFloat(prev.price);
                          if (ventaNum > 0 && !isNaN(offerPrice)) {
                            newState.offer_discount_percentage = ((1 - offerPrice / ventaNum) * 100).toFixed(2);
                          }
                        }
                      } else {
                        newState.price_with_iva = '';
                        newState.profit_percentage = '';
                        if (isOfferActive) newState.offer_discount_percentage = '';
                      }
                      return newState;
                    });
                  }} 
                  onBlur={(e) => harmonizePrice('original_price', e.target.value)}
                  placeholder="0" className="block w-full rounded-lg border-blue-200 px-4 py-2.5 bg-white text-slate-900 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm font-bold" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-tight">Valor Final + IVA (19%) - Lectura</label>
              <div className="relative">
                <span className="absolute inset-y-0 left-3 flex items-center text-slate-400 font-bold">$</span>
                <input type="number" name="price_with_iva" value={productForm.price_with_iva} readOnly className="block w-full rounded-lg border-slate-200 pl-8 pr-4 py-2.5 bg-slate-100 text-slate-500 shadow-inner sm:text-sm font-mono cursor-not-allowed" />
              </div>
            </div>
          </div>
          )}

          <div className="flex items-center gap-3">
             <input id="is-offer" type="checkbox" checked={isOfferActive} onChange={e => setIsOfferActive(e.target.checked)} className="h-4 w-4 rounded border-slate-600 text-primary focus:ring-primary"/>
             <label htmlFor="is-offer" className="text-sm font-medium text-slate-700">Oferta</label>
          </div>
          {isOfferActive && (
            <div className="space-y-6 p-4 border border-slate-200 rounded-lg bg-slate-50">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Precio de Oferta <span className="text-red-500">*</span></label>
                  <input type="number" name="price" value={productForm.price} onChange={handleFormChange} required={isOfferActive} placeholder="Ej: 249000" className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Porcentaje de Descuento (%)</label>
                  <div className="relative">
                    <input type="number" name="offer_discount_percentage" value={productForm.offer_discount_percentage} onChange={handleFormChange} placeholder="Ej: 20" className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm pr-10" step="0.01" />
                    <span className="absolute inset-y-0 right-3 flex items-center text-slate-400 font-bold">%</span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">Inicio de Oferta <span className="text-red-500">*</span></label>
                      <input type="datetime-local" name="offer_start_date" value={productForm.offer_start_date} onChange={handleFormChange} required={isOfferActive} className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm" />
                  </div>
                  <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">Finalización de Oferta <span className="text-red-500">*</span></label>
                      <input type="datetime-local" name="offer_end_date" value={productForm.offer_end_date} onChange={handleFormChange} required={isOfferActive} className="block w-full rounded-lg border-slate-600 px-4 py-[10.5px] bg-white text-slate-900 shadow-[0_2px_4px_rgba(0,0,0,0.25)] focus:border-primary focus:ring-primary sm:text-sm" />
                  </div>
              </div>
            </div>
          )}

          <div>
            <div className="flex flex-col mb-2">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-medium text-slate-700">Imágenes (Max 5) <span className="text-red-500">*</span></label>
                <span className="text-xs text-slate-500">{imagePreviewUrls.length} / 5</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                <span className="font-bold">Recomendado:</span> 1200 x 1200 px (Relación 1:1) &bull; <span className="font-bold">Mínimo:</span> 800 x 800 px &bull; <span className="font-bold">Formato:</span> WebP o JPG.
              </p>
            </div>
            
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              {imagePreviewUrls.map((preview) => (
                <div key={preview.id} className="relative aspect-square rounded-lg border border-slate-200 overflow-hidden bg-slate-100 group">
                  <Image src={preview.url} alt="Preview" fill sizes="(max-width: 768px) 50vw, 10vw" className="object-cover" />
                  <button 
                    type="button" 
                    onClick={() => handleRemoveImage(preview.id)}
                    className="absolute top-1 right-1 size-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-md"
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                  {!preview.isExisting && (
                    <span className="absolute bottom-1 left-1 bg-primary text-white text-[8px] px-1 rounded uppercase font-bold">Nuevo</span>
                  )}
                </div>
              ))}
              
              {imagePreviewUrls.length < 5 && (
                <label className="aspect-square flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-600 bg-slate-50 hover:border-primary hover:bg-slate-100 cursor-pointer transition-all">
                  <span className="material-symbols-outlined text-slate-400 text-3xl">add_a_photo</span>
                  <span className="text-[10px] font-medium text-slate-500 mt-1">Añadir</span>
                  <input type="file" className="sr-only" onChange={handleImageChange} accept="image/*" multiple />
                </label>
              )}
            </div>
          </div>
        </form>
        <div className="p-4 sm:p-6 border-t border-slate-200 bg-slate-50 flex justify-end gap-3 shrink-0">
          <button onClick={handleCloseModal} type="button" className="px-5 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-bold shadow-sm hover:bg-slate-50">Cancelar</button>
          <button form="product-form" disabled={isSubmitting} type="submit" className="px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-sm font-bold shadow-md disabled:bg-primary/50 disabled:cursor-not-allowed transition-all">
            {isSubmitting ? (productToEdit ? 'Guardando...' : 'Creando...') : (productToEdit ? 'Guardar Cambios' : 'Crear Producto')}
          </button>
        </div>
      </div>
    </div>
  )}

      {/* MODAL ALERTA SKU DUPLICADO */}
      {duplicateSkuAlert && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[130] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in duration-300 border border-amber-100">
            <div className="p-6 text-center">
              <div className="size-16 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto mb-4">
                <span className="material-symbols-outlined text-amber-600 text-[34px]">
                  warning
                </span>
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2 font-display">
                SKU ya registrado
              </h3>
              <p className="text-slate-600 text-sm font-display leading-relaxed mb-4">
                Ya existe un producto registrado con el código SKU{" "}
                <span className="font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded-md font-mono">
                  {duplicateSkuAlert.sku}
                </span>
                .
              </p>
              {duplicateSkuAlert.existingName && (
                <div className="bg-amber-50/70 border border-amber-200/70 rounded-xl p-3 mb-6 text-left flex items-center gap-3">
                  <span className="material-symbols-outlined text-amber-600 text-[22px] shrink-0">
                    inventory_2
                  </span>
                  <div className="overflow-hidden">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 font-display">
                      Producto existente:
                    </p>
                    <p className="text-sm font-bold text-slate-900 truncate font-display">
                      {duplicateSkuAlert.existingName}
                    </p>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setDuplicateSkuAlert(null)}
                className="w-full px-6 py-3 bg-primary text-white rounded-xl text-sm font-bold hover:bg-primary-dark transition-all shadow-lg shadow-primary/20 font-display active:scale-95"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

{isDeleteModalOpen && productToDelete && (<div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true"><div className="bg-white rounded-xl shadow-2xl w-full max-w-md flex flex-col"><div className="p-6 flex items-start gap-4"><div className="size-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0"><span className="material-symbols-outlined text-3xl">warning</span></div><div><h2 className="text-xl font-bold text-slate-900">Eliminar Producto</h2><p className="text-slate-600 mt-2">¿Estás seguro de que quieres eliminar "<strong>{productToDelete?.name}</strong>"? Esta acción es irreversible.</p></div></div><div className="p-6 border-t border-slate-200 bg-slate-50 flex justify-end gap-3"><button onClick={closeDeleteModal} type="button" className="px-5 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-bold shadow-sm hover:bg-slate-50">Cancelar</button><button onClick={handleConfirmDelete} disabled={isDeleting} type="button" className="px-5 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-bold shadow-md disabled:bg-red-600/50 disabled:cursor-not-allowed transition-all">{isDeleting ? 'Eliminando...' : 'Sí, eliminar'}</button></div></div></div>)}

      {/* Modal de Progreso/Procesamiento */}
      {isProcessingImport && (
        <div className="fixed inset-0 bg-slate-900/60 z-[120] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-8 text-center animate-in fade-in zoom-in duration-200">
            <div className="size-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-6">
              <span className="material-symbols-outlined text-4xl text-primary animate-pulse">upload_file</span>
            </div>
            <h3 className="text-xl font-bold text-slate-900 mb-2">Procesando Archivo</h3>
            <p className="text-slate-500 mb-6 text-sm">Estamos analizando y validando la información de los productos...</p>
            
            <div className="w-full bg-slate-100 rounded-full h-3 mb-2 overflow-hidden">
              <div 
                className="bg-primary h-full transition-all duration-300 ease-out" 
                style={{ width: `${importProgress}%` }}
              ></div>
            </div>
            <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>{importProgress}% completado</span>
              <span>{bulkImportData.length} productos detectados</span>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmación de Carga Masiva (Preview) */}
      {isShowImportPreview && (
        <div className="fixed inset-0 bg-slate-900/60 z-[110] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-white relative z-10">
              <div className="flex items-center gap-4">
                <div className="size-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-3xl">fact_check</span>
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900 font-display">Confirmación de Carga</h2>
                  <p className="text-sm text-slate-500 mt-1">Revisa los detalles antes de subir al sistema.</p>
                </div>
              </div>
              <div className="flex gap-4">
                <div className="text-center px-4 py-2 bg-emerald-50 rounded-lg border border-emerald-100">
                  <span className="block text-xl font-bold text-emerald-600 leading-tight">
                    {processedBulkData.filter(p => !p._incomplete).length}
                  </span>
                  <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider">Correctos</span>
                </div>
                <div className="text-center px-4 py-2 bg-amber-50 rounded-lg border border-amber-100">
                  <span className="block text-xl font-bold text-amber-600 leading-tight">
                    {processedBulkData.filter(p => p._incomplete).length}
                  </span>
                  <span className="text-[10px] font-bold text-amber-500 uppercase tracking-wider">Incompletos</span>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-0 custom-scrollbar bg-slate-50">
              <table className="w-full text-left border-collapse min-w-[1000px]">
                <thead className="sticky top-0 z-20 bg-slate-100 border-b border-slate-200 shadow-sm">
                  <tr>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">SKU</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Nombre</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Bodega Principal / Aux</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Precio USD / COP</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Precio + IVA</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-center">Stock P / A / T</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Observaciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {processedBulkData.map((p, idx) => (
                    <tr key={idx} className="hover:bg-white transition-colors bg-white">
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-slate-900 font-mono">
                        {p.sku || <span className="text-red-500 italic">SIN SKU</span>}
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-sm font-medium text-slate-900 line-clamp-1">{p.name || 'N/A'}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span className="px-2 py-0.5 bg-indigo-50 border border-indigo-100 rounded text-[10px] font-bold text-indigo-600 uppercase">P: {p._warehouseName}</span>
                          {p.auxiliary_warehouse_id && <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-bold text-slate-500 uppercase">A: {p.auxiliary_warehouse_id}</span>}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm font-bold text-slate-900">${formatCurrency(p.original_price)} COP</div>
                        {p.price_usd && <div className="text-[10px] font-medium text-emerald-600">(${formatCurrency(p.price_usd)} USD)</div>}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm font-bold text-primary">${formatCurrency(p.price_with_iva)}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <div className="flex flex-col items-center">
                          <span className="text-sm font-bold text-slate-900">{p.main_warehouse_stock} / {p.auxiliary_warehouse_stock}</span>
                          <span className="text-[10px] font-bold text-primary uppercase tracking-tighter">Total: {p.stock_quantity}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-wrap gap-1">
                          {p._errorFields.map((f: string, i: number) => (
                            <span key={i} className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase border ${f === 'Agregar imagen' ? 'bg-primary/5 text-primary border-primary/20' : 'bg-red-50 text-red-600 border-red-200'}`}>{f}</span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-6 bg-white border-t border-slate-100 flex flex-col gap-4">
              {processedBulkData.some(p => p._incomplete) && (
                <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3">
                  <span className="material-symbols-outlined text-amber-600">warning</span>
                  <p className="text-xs text-amber-800 leading-relaxed font-medium">
                    Hay productos con información faltante. Se cargarán en el sistema y aparecerán resaltados en rojo para que los completes manualmente.
                  </p>
                </div>
              )}
              
              <div className="flex gap-4">
                <button 
                  onClick={() => setIsShowImportPreview(false)} 
                  className="flex-1 px-6 py-4 border border-slate-200 bg-white text-slate-700 rounded-2xl text-sm font-bold hover:bg-slate-50 transition-all font-display shadow-sm"
                >
                  Cancelar Cargue
                </button>
                <button 
                  onClick={async () => {
                    await finalizeImport(processedBulkData);
                  }}
                  className="flex-[2] px-6 py-4 bg-primary text-white rounded-2xl text-base font-bold hover:bg-primary-dark transition-all shadow-xl shadow-primary/30 font-display flex items-center justify-center gap-2"
                >
                  <span className="material-symbols-outlined text-2xl">publish</span>
                  Confirmar y Subir {processedBulkData.length} Productos
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>

      <AdminActionFooter>
        <button 
          onClick={handleOpenCreateModal}
          className="flex-1 flex items-center justify-center gap-2 bg-primary text-white p-4 rounded-xl font-bold shadow-lg shadow-primary/20 hover:bg-primary-dark transition-all active:scale-95"
        >
          <Plus size={20} />
          Nuevo
        </button>
        <button 
          onClick={() => setIsBulkImportModalOpen(true)}
          className="flex-1 flex items-center justify-center gap-2 bg-white border border-slate-200 text-slate-700 p-4 rounded-xl font-bold shadow-sm hover:bg-slate-50 transition-all active:scale-95"
        >
          <FileUp size={20} />
          Importar
        </button>
      </AdminActionFooter>
    </>
  );
}
