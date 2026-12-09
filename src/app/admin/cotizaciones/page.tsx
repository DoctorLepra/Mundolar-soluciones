'use client';

import React, { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import Image from 'next/image';
import { usePageTitle } from '@/hooks/usePageTitle';
import RoleGuard from '@/components/admin/RoleGuard';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { notifyAdmins } from '@/lib/notifications';
import { formatCurrency, formatQuoteId, roundIvaPrice } from '@/lib/utils';
import * as XLSX from 'xlsx';
import AdminActionFooter from '@/components/admin/AdminActionFooter';
import { Plus } from 'lucide-react';

interface Client {
  id: string;
  full_name: string | null;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  document_type: string | null;
  document_number: string | null;
  client_type: 'Natural' | 'Empresa';
  nit: string | null;
  contact_person: string | null;
  position: string | null;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  description?: string | null;
  price: number;
  price_usd?: number | null;
  profit_percentage?: number | null;
  cost?: number | null;
  image_urls: string | string[] | null;
  stock_quantity: number;
  product_type?: string;
  rental_price?: number | null;
  brands?: { name: string } | null;
  categories?: { name: string } | null;
}

const getFirstProductImage = (urls: unknown): string | null => {
  if (!urls) return null;
  let first = '';
  if (Array.isArray(urls)) {
    first = typeof urls[0] === 'string' ? urls[0].trim() : '';
  } else if (typeof urls === 'string') {
    const trimmed = urls.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed) && typeof parsed[0] === 'string') {
          first = parsed[0].trim();
        }
      } catch {
        first = trimmed.split(',')[0]?.trim() || '';
      }
    } else {
      first = trimmed.split(',')[0]?.trim() || '';
    }
  }
  return first && (first.startsWith('http') || first.startsWith('/')) ? first : null;
};

interface UserProfile {
  id: string;
  full_name: string;
  role: string;
}

interface QuoteItem {
  product: Product;
  quantity: number;
  unit_price: number;
  is_rental?: boolean;
  rental_days?: number;
}

interface Quote {
  id: string;
  quote_number: string;
  created_at: string;
  client_id: string;
  total_amount: number;
  subtotal: number;
  discount_percentage: number;
  status: string;
  observations: string | null;
  valid_until: string | null;
  clients?: Client;
  created_by_id?: string | null;
  profiles?: {
    full_name: string | null;
    role: string | null;
  };
}

const DEFAULT_CONDITIONS = {
  venta: `* Disponibilidad: Inmediata, sujeto rotación inventario almacén
* Tiempo de entrega: Despacho una vez cancelada la factura
* Cuenta Bancaria: Bancolombia ahorros No. 74300004050 Mundolar Soluciones Sas
* Cuenta Bancaria: Banco Caja Social ahorros No. 24122592885 Mundolar Soluciones Sas
* Mercancía legalmente importada original Motorola, Hytera, Kenwood, Icom, Vertex, Txpro.
* Transporte a nivel nacional: el envìo y/o despacho se realiza por la transportadora que 
   indique el cliente final  y bajo la responsabilidad de este.
* Obsequio. Programación de radios de comunicaciones`,
  alquiler: `* Radios Incluyen: bateria, clip, antena y cargador completo  -  En perfectas condiciones para la operación
* Se debe tener registro de cliente actualizado a la fecha de solicitar el servicio
* Todo alquiler maneja un deposito en efectivo, valor que se devuelve al momento de recibir los equipos
* Al momento de entregar el servicio de alquiler se emite carta compromisoria para firmas y compromisos
* Todo servicio debe ser solicitado formalmente con ocho (8) dìas de anterioridad.
* Transporte a nivel nacional: el envìo y/o despacho se realiza por la transportadora que 
   indique el cliente final  y bajo la responsabilidad de este.
* Cuenta Bancaria: Bancolombia ahorros No. 74300004050 Mundolar Soluciones Sas
* Cuenta Bancaria: Banco Caja Social ahorros No. 24122592885 Mundolar Soluciones Sas`,
  mantenimiento: `* Garantìa mano de obra: 40 dìas sobre las mismas reparaciones efectuadas
* Todo radio es diagnosticado bajo una orden de servicio, permitiendo un historial tècnico de cada equipo.
* Forma de pago: Contado, en caso de no aprobaciòn el valor por cada equipo diagnosticado es de $18.000
* Cuenta Bancaria: Bancolombia ahorros No. 74300004050 Mundolar Soluciones Sas
* Cuenta Bancaria: Banco Caja Social ahorros No. 24122592885 Mundolar Soluciones Sas
* Mercancía legalmente importada original Motorola, Hytera, Kenwood, Icom, Vertex, Txpro.
* Transporte a nivel nacional: el envìo y/o despacho se realiza por la transportadora que 
   indique el cliente final  y bajo la responsabilidad de este.`
};

const DEFAULT_NOTE = `Los equipos, accesorios, repuestos son cotizados de acuerdo a las fichas técnicas y/o recomendaciones brindadas por parte del cliente, por favor revisar las especificaciones técnicas (datasheet) de cada modelo de equipo mencionado antes de adquirirlas, es libertad y responsabilidad propia del mismo.`;

const getDefaultValidUntil = (businessDays: number = 3): string => {
  const date = new Date();
  let added = 0;
  while (added < businessDays) {
    date.setDate(date.getDate() + 1);
    const day = date.getDay();
    if (day !== 0 && day !== 6) {
      added++;
    }
  }
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

function AdminQuotesPageContent() {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isClientSearchModalOpen, setIsClientSearchModalOpen] = useState(false);
  const [isProductSearchModalOpen, setIsProductSearchModalOpen] = useState(false);
  const [selectedQuoteItems, setSelectedQuoteItems] = useState<any[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [searchingClient, setSearchingClient] = useState(false);

  // Descripciones personalizadas para el PDF (temporales, no afectan la BD)
  const [pdfDescriptions, setPdfDescriptions] = useState<Record<number, string>>({});
  const [editingDescIdx, setEditingDescIdx] = useState<number | null>(null);

  // Search & Filter
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [userFilter, setUserFilter] = useState('all');
  const [isFiltersVisible, setIsFiltersVisible] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  // Report State
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [reportStartDate, setReportStartDate] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1)
      .toISOString()
      .split('T')[0]
  );
  const [reportEndDate, setReportEndDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);

  // Client search states
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  
  // UI states for Sidebar
  const [isStatusMenuOpen, setIsStatusMenuOpen] = useState(false);
  const [isContactMenuOpen, setIsContactMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);
  const contactMenuRef = useRef<HTMLDivElement>(null);
  
  // Product search states
  const [productSearchTerm, setProductSearchTerm] = useState('');
  const [productTypeFilter, setProductTypeFilter] = useState('all');
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProducts, setSelectedProducts] = useState<QuoteItem[]>([]);

  // Quote form states
  const [quoteForm, setQuoteForm] = useState({
    observations: DEFAULT_NOTE,
    discount_percentage: '0',
    valid_until: '',
    conditions: {
      venta: { enabled: false, text: DEFAULT_CONDITIONS.venta },
      alquiler: { enabled: false, text: DEFAULT_CONDITIONS.alquiler },
      mantenimiento: { enabled: false, text: DEFAULT_CONDITIONS.mantenimiento }
    }
  });

  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const [trm, setTrm] = useState<number | null>(null);
  const [loadingTrm, setLoadingTrm] = useState(false);
  const [isRenewingTrm, setIsRenewingTrm] = useState(false);

  const fetchTRM = async (): Promise<number | null> => {
    setLoadingTrm(true);
    try {
      let rawTrm: number | null = null;
      try {
        const trmRes = await fetch('https://co.dolarapi.com/v1/trm');
        const trmData = await trmRes.json();
        if (trmData && typeof trmData.valor === 'number') {
          rawTrm = trmData.valor;
        }
      } catch {
        // Fallback
      }
      if (!rawTrm) {
        const response = await fetch('https://co.dolarapi.com/v1/cotizaciones/usd');
        const data = await response.json();
        if (data && (data.venta || data.compra)) {
          rawTrm = data.venta || data.compra;
        }
      }
      if (rawTrm) {
        const roundedTrm = Math.round(rawTrm / 10) * 10;
        setTrm(roundedTrm);
        return roundedTrm;
      }
      return null;
    } catch (err) {
      console.error('Error fetching TRM:', err);
      return null;
    } finally {
      setLoadingTrm(false);
    }
  };

  const searchParams = useSearchParams();
  const quoteIdFromUrl = searchParams.get('id');

  useEffect(() => {
    fetchQuotes();
    fetchUserProfile();
    fetchTRM();
    if (quoteIdFromUrl) {
      setSelectedQuoteId(quoteIdFromUrl);
    }

    // Realtime subscription for quotes
    const quotesChannel = supabase
      .channel('quotes-realtime')
      .on(
        'postgres_changes',
        { event: '*', table: 'quotes', schema: 'public' },
        () => fetchQuotes()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(quotesChannel);
    };
  }, [quoteIdFromUrl]);

  const fetchUserProfile = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data: profile, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();

      if (error) throw error;
      setCurrentUserProfile(profile);
    } catch (error) {
      console.error('Error fetching user profile:', error);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter]);

  useEffect(() => {
    if (selectedQuoteId) {
      fetchQuoteItems(selectedQuoteId);
    } else {
      setSelectedQuoteItems([]);
    }
    // Resetear descripciones personalizadas al cambiar de cotización
    setPdfDescriptions({});
    setEditingDescIdx(null);
  }, [selectedQuoteId]);

  // Handle dropdowns click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (statusMenuRef.current && !statusMenuRef.current.contains(event.target as Node)) {
        setIsStatusMenuOpen(false);
      }
      if (contactMenuRef.current && !contactMenuRef.current.contains(event.target as Node)) {
        setIsContactMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fetchQuotes = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('quotes')
        .select(`
          *,
          clients (*),
          profiles:created_by_id (full_name, role)
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setQuotes(data || []);
    } catch (error: any) {
      console.error('Error fetching quotes:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchQuoteItems = async (quoteId: string) => {
    try {
      setLoadingItems(true);
      const { data, error } = await supabase
        .from('quote_items')
        .select(`
          quantity,
          unit_price,
          is_rental,
          rental_days,
          products (*)
        `)
        .eq('quote_id', quoteId);

      if (error) throw error;
      setSelectedQuoteItems(data || []);
    } catch (error: any) {
      console.error('Error fetching quote items:', error);
    } finally {
      setLoadingItems(false);
    }
  };

  const fetchClients = async (search: string = '') => {
    try {
      let query = supabase.from('clients').select('*');
      if (search) {
        // Búsqueda más robusta incluyendo NIT y correo
        query = query.or(`full_name.ilike.%${search}%,company_name.ilike.%${search}%,document_number.ilike.%${search}%,nit.ilike.%${search}%,email.ilike.%${search}%`);
      }
      const { data, error } = await query.limit(15);
      if (error) throw error;
      setClients(data || []);
    } catch (error: any) {
      console.error('Error fetching clients:', error);
    }
  };

  const fetchProducts = async () => {
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*, brands(name), categories(name)')
        .eq('status', 'Activo')
        .order('created_at', { ascending: false });
      if (error) throw error;
      setProducts(data || []);
    } catch (error: any) {
      console.error('Error fetching products:', error);
    }
  };

  useEffect(() => {
    if (isProductSearchModalOpen) {
      fetchProducts();
    }
  }, [isProductSearchModalOpen]);

  const filteredModalProducts = useMemo(() => {
    const searchTermLower = productSearchTerm.toLowerCase();
    return products.filter(product => {
      const productCategory = product.categories?.name?.toLowerCase() || '';
      const productBrand = product.brands?.name?.toLowerCase() || '';

      const matchesSearch =
        searchTermLower === '' ||
        product.name.toLowerCase().includes(searchTermLower) ||
        (product.sku && product.sku.toLowerCase().includes(searchTermLower)) ||
        (product.description && product.description.toLowerCase().includes(searchTermLower)) ||
        productBrand.includes(searchTermLower) ||
        productCategory.includes(searchTermLower) ||
        (product.price ?? '').toString().includes(searchTermLower) ||
        (product.stock_quantity ?? '').toString().includes(searchTermLower);

      const matchesType = productTypeFilter === 'all' || product.product_type === productTypeFilter;

      return matchesSearch && matchesType;
    });
  }, [products, productSearchTerm, productTypeFilter]);

  // Handle client selection from modal
  // Auto-selección de cliente por documento/NIT en Cotizaciones
  useEffect(() => {
    const term = clientSearchTerm.trim();
    if (selectedClient && (selectedClient.document_number === term || selectedClient.nit === term)) {
      return;
    }

    if (!term || term.length < 6) {
      return;
    }

    const timer = setTimeout(async () => {
      try {
        console.log('Buscando cliente automáticamente por:', term);
        const { data, error } = await supabase
          .from('clients')
          .select('*')
          .or(`document_number.eq."${term}",nit.eq."${term}"`)
          .limit(1)
          .single();
        
        if (data && !error) {
          console.log('Cliente encontrado auto:', data);
          setSelectedClient(data);
        }
      } catch (err) {
        // Silenciosamente fallar si no hay coincidencia exacta
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [clientSearchTerm, selectedClient]);

  const handleSelectClient = (client: Client) => {
    setSelectedClient(client);
    setClientSearchTerm(client.document_number || client.nit || '');
    setIsClientSearchModalOpen(false);
  };

  const [nextQuoteNumber, setNextQuoteNumber] = useState('COT-xxxx');

  useEffect(() => {
    const fetchNextNumber = async () => {
      const currentYear = new Date().getFullYear().toString().slice(-2);
      try {
        const { data: lastQuote } = await supabase
          .from('quotes')
          .select('quote_number')
          .order('created_at', { ascending: false })
          .limit(1);
        
        if (lastQuote && lastQuote.length > 0) {
          const lastNumStr = lastQuote[0].quote_number;
          // Match new format: YY-NNNN (removed COT-)
          const match = lastNumStr.match(/(\d{2})-(\d{4})/);
          
          if (match) {
            const lastYear = match[1];
            const lastSeq = parseInt(match[2]);
            
            if (lastYear === currentYear) {
              setNextQuoteNumber(`${currentYear}-${(lastSeq + 1).toString().padStart(4, '0')}`);
            } else {
              // Year changed, reset sequence to 3000
              setNextQuoteNumber(`${currentYear}-3000`);
            }
          } else {
            // Check for previous COT-YY-NNNN format or COT-####
            const cotMatch = lastNumStr.match(/COT-(\d{2})-(\d{4})/) || lastNumStr.match(/COT-(\d{4})/);
            if (cotMatch) {
              setNextQuoteNumber(`${currentYear}-3000`);
            } else {
              setNextQuoteNumber(`${currentYear}-3000`);
            }
          }
        } else {
          // No quotes at all, start at 3000
          setNextQuoteNumber(`${currentYear}-3000`);
        }
      } catch (error) {
        console.error("Error calculating next quote number:", error);
        setNextQuoteNumber(`${currentYear}-3000`); // Fallback
      }
    };
    if (isCreateModalOpen) fetchNextNumber();
  }, [isCreateModalOpen]);

  const handleAddProduct = (product: Product) => {
    if (product.stock_quantity <= 0) {
      alert('Producto sin stock disponible');
      return;
    }
    const isRental = product.product_type === 'alquiler';
    const unitPrice = isRental && product.rental_price ? product.rental_price : product.price;

    setSelectedProducts(prev => {
      const existing = prev.find(p => p.product.id === product.id);
      if (existing) {
        if (existing.quantity + 1 > product.stock_quantity) {
          alert('No se puede exceder el stock disponible');
          return prev;
        }
        return prev.map(p => 
          p.product.id === product.id ? { ...p, quantity: p.quantity + 1 } : p
        );
      } else {
        return [...prev, {
          product,
          quantity: 1,
          unit_price: unitPrice,
          is_rental: isRental,
          rental_days: isRental ? 1 : undefined
        }];
      }
    });
  };

  const handleQuantityChange = (productId: string, quantity: number) => {
    setSelectedProducts(prev => {
      if (quantity <= 0) {
        return prev.filter(p => p.product.id !== productId);
      } else {
        const item = prev.find(p => p.product.id === productId);
        if (item && quantity > item.product.stock_quantity) {
          alert(`Solo hay ${item.product.stock_quantity} unidades disponibles`);
          return prev;
        }
        return prev.map(p =>
          p.product.id === productId ? { ...p, quantity } : p
        );
      }
    });
  };

  const handleRentalDaysChange = (productId: string, days: number) => {
    setSelectedProducts(prev => prev.map(p =>
      p.product.id === productId ? { ...p, rental_days: Math.max(1, days) } : p
    ));
  };

  const calculateSubtotal = () => {
    return selectedProducts.reduce((sum, item) => {
      const multiplier = item.is_rental && item.rental_days ? item.rental_days : 1;
      return sum + ((item.unit_price * item.quantity) * multiplier);
    }, 0);
  };

  const calculateTotal = () => {
    const subtotal = calculateSubtotal();
    const discount = (subtotal * parseFloat(quoteForm.discount_percentage || '0')) / 100;
    return subtotal - discount;
  };

  const handleSubmitQuote = async () => {
    if (!selectedClient) {
      alert('Seleccione un cliente');
      return;
    }
    if (selectedProducts.length === 0) {
      alert('Agregue al menos un producto');
      return;
    }

    try {
      setIsSubmitting(true);
      const subtotal = calculateSubtotal();
      const total = calculateTotal();
      let quoteId = selectedQuoteId;

      const observationsJson = JSON.stringify({
        general: quoteForm.observations,
        venta: quoteForm.conditions.venta,
        alquiler: quoteForm.conditions.alquiler,
        mantenimiento: quoteForm.conditions.mantenimiento
      });

      if (isEditMode && quoteId) {
        const { error: quoteUpdateError } = await supabase
          .from('quotes')
          .update({
            subtotal,
            discount_percentage: parseFloat(quoteForm.discount_percentage),
            total_amount: total,
            observations: observationsJson,
            valid_until: quoteForm.valid_until || null
          })
          .eq('id', quoteId);

        if (quoteUpdateError) throw quoteUpdateError;

        // Delete old items
        const { error: deleteError } = await supabase
          .from('quote_items')
          .delete()
          .eq('quote_id', quoteId);
        
        if (deleteError) throw deleteError;
      } else {
        const { data: quoteData, error: quoteError } = await supabase
          .from('quotes')
          .insert([{
            quote_number: nextQuoteNumber, // Ensure the new format is saved
            client_id: selectedClient.id,
            subtotal,
            discount_percentage: parseFloat(quoteForm.discount_percentage),
            total_amount: total,
            observations: observationsJson,
            valid_until: quoteForm.valid_until || null,
            status: 'Pendiente',
            created_by_id: (await supabase.auth.getUser()).data.user?.id
          }])
          .select()
          .single();

        if (quoteError) throw quoteError;
        quoteId = quoteData.id;
      }

      const items = selectedProducts.map(p => ({
        quote_id: quoteId,
        product_id: p.product.id,
        quantity: p.quantity,
        unit_price: p.unit_price,
        total_price: p.unit_price * p.quantity * (p.is_rental && p.rental_days ? p.rental_days : 1),
        is_rental: p.is_rental || false,
        rental_days: p.is_rental ? (p.rental_days || 1) : null
      }));

      const { error: itemsError } = await supabase.from('quote_items').insert(items);
      if (itemsError) throw itemsError;

      // Notification Logic
      if (currentUserProfile?.role === 'Ejecutivo de cuenta') {
        const quoteNumber = isEditMode ? 'Existente' : (typeof quoteId === 'string' ? 'Nueva' : '');
        await notifyAdmins({
          title: isEditMode ? 'Cotización Actualizada' : 'Nueva Cotización Generada',
          message: isEditMode 
            ? `El Ejecutivo de cuenta ${currentUserProfile.full_name} ha actualizado una cotización.`
            : `El Ejecutivo de cuenta ${currentUserProfile.full_name} ha generado una nueva cotización.`,
          type: 'quote',
          related_id: quoteId || undefined
        });
      }

      setIsCreateModalOpen(false);
      setIsEditMode(false);
      setSelectedClient(null);
      setSelectedProducts([]);
      setQuoteForm({ 
        observations: '', 
        discount_percentage: '0', 
        valid_until: '',
        conditions: {
          venta: { enabled: false, text: DEFAULT_CONDITIONS.venta },
          alquiler: { enabled: false, text: DEFAULT_CONDITIONS.alquiler },
          mantenimiento: { enabled: false, text: DEFAULT_CONDITIONS.mantenimiento }
        }
      });
      fetchQuotes();
      if (isEditMode && typeof quoteId === 'string' && quoteId === selectedQuoteId) {
        fetchQuoteItems(quoteId);
      }
      alert(isEditMode ? 'Cotización actualizada' : 'Cotización creada con éxito');
    } catch (error: any) {
      console.error('Error saving quote:', error);
      alert('Error al guardar: ' + error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (quoteId: string, newStatus: string) => {
    try {
      const { error } = await supabase
        .from('quotes')
        .update({ status: newStatus })
        .eq('id', quoteId);

      if (error) throw error;
      setQuotes(quotes.map(q => q.id === quoteId ? { ...q, status: newStatus } : q));
    } catch (error: any) {
      console.error('Error updating status:', error);
      alert('Error al actualizar el estado');
    }
  };

  const handleDeleteQuote = async (quoteId: string) => {
    if (!confirm('¿Está seguro de que desea eliminar esta cotización?')) return;
    try {
      const { error } = await supabase
        .from('quotes')
        .delete()
        .eq('id', quoteId);

      if (error) throw error;
      setQuotes(quotes.filter(q => q.id !== quoteId));
      setSelectedQuoteId(null);
      alert('Cotización eliminada');
    } catch (error: any) {
      console.error('Error deleting quote:', error);
      alert('Error al eliminar');
    }
  };

  const handleOpenCreateModal = () => {
    setIsEditMode(false);
    setSelectedClient(null);
    setSelectedProducts([]);
    setQuoteForm({ 
      observations: DEFAULT_NOTE, 
      discount_percentage: '0', 
      valid_until: getDefaultValidUntil(3),
      conditions: {
        venta: { enabled: false, text: DEFAULT_CONDITIONS.venta },
        alquiler: { enabled: false, text: DEFAULT_CONDITIONS.alquiler },
        mantenimiento: { enabled: false, text: DEFAULT_CONDITIONS.mantenimiento }
      }
    });
    setClientSearchTerm('');
    setProductSearchTerm('');
    setIsCreateModalOpen(true);
  };

  const computeUpdatedProductUnitPrice = (prod: Product, currentTrm: number | null, isRental?: boolean): number => {
    if (isRental && prod.rental_price) {
      return prod.rental_price;
    }
    if (prod.price_usd && prod.price_usd > 0 && currentTrm) {
      const newCost = Math.round(prod.price_usd * currentTrm);
      const profitPct = prod.profit_percentage || 0;
      const ventaSugerida = newCost * (1 + profitPct / 100);
      const finalRounded = roundIvaPrice(Math.round(ventaSugerida * 1.19));
      return Math.round(finalRounded / 1.19);
    }
    return prod.price;
  };

  const handleUpdateModalPricesWithTrm = async () => {
    setIsRenewingTrm(true);
    try {
      const currentTrm = trm || (await fetchTRM());
      if (!currentTrm) {
        alert('No se pudo obtener la TRM actual.');
        return;
      }
      const prodIds = selectedProducts.map(p => p.product.id);
      const { data: freshProducts } = await supabase
        .from('products')
        .select('*')
        .in('id', prodIds);

      setSelectedProducts(prev =>
        prev.map(item => {
          const freshProd = freshProducts?.find(fp => fp.id === item.product.id) || item.product;
          const updatedUnitPrice = computeUpdatedProductUnitPrice(freshProd, currentTrm, item.is_rental);
          return {
            ...item,
            product: freshProd,
            unit_price: updatedUnitPrice,
          };
        })
      );
      setQuoteForm(prev => ({
        ...prev,
        valid_until: getDefaultValidUntil(3),
      }));
      alert(`Precios y vigencia (3 días hábiles) actualizados con el dólar de hoy ($${formatCurrency(currentTrm)}).`);
    } catch (err) {
      console.error('Error updating quote prices with TRM:', err);
      alert('Hubo un error al actualizar los precios con la TRM.');
    } finally {
      setIsRenewingTrm(false);
    }
  };

  const handleRenewQuoteFromSidebar = async (quoteId: string) => {
    setIsRenewingTrm(true);
    try {
      const currentTrm = trm || (await fetchTRM());
      if (!currentTrm) {
        alert('No se pudo obtener la TRM actual.');
        return;
      }
      const quote = quotes.find(q => q.id === quoteId);
      if (!quote || selectedQuoteItems.length === 0) return;

      const prodIds = selectedQuoteItems.map(item => item.products?.id).filter(Boolean);
      const { data: freshProducts } = await supabase
        .from('products')
        .select('*')
        .in('id', prodIds);

      const updatedItems = selectedQuoteItems.map(item => {
        const freshProd = freshProducts?.find(fp => fp.id === item.products?.id) || item.products;
        const newUnitPrice = computeUpdatedProductUnitPrice(freshProd, currentTrm, item.is_rental);
        const multiplier = item.is_rental && item.rental_days ? item.rental_days : 1;
        return {
          quote_id: quoteId,
          product_id: freshProd.id,
          quantity: item.quantity,
          unit_price: newUnitPrice,
          total_price: newUnitPrice * item.quantity * multiplier,
          is_rental: item.is_rental || false,
          rental_days: item.is_rental ? (item.rental_days || 1) : null,
        };
      });

      const newSubtotal = updatedItems.reduce((sum, i) => sum + i.total_price, 0);
      const discount = (newSubtotal * (quote.discount_percentage || 0)) / 100;
      const newTotal = newSubtotal - discount;
      const newValidUntil = getDefaultValidUntil(3);

      const { error: delErr } = await supabase.from('quote_items').delete().eq('quote_id', quoteId);
      if (delErr) throw delErr;

      const { error: insErr } = await supabase.from('quote_items').insert(updatedItems);
      if (insErr) throw insErr;

      const { error: updErr } = await supabase
        .from('quotes')
        .update({
          subtotal: newSubtotal,
          total_amount: newTotal,
          status: 'Renovada',
          valid_until: newValidUntil,
        })
        .eq('id', quoteId);
      if (updErr) throw updErr;

      await fetchQuotes();
      await fetchQuoteItems(quoteId);
      alert(`Cotización renovada con el dólar de hoy ($${formatCurrency(currentTrm)}) y vigencia a 3 días hábiles.`);
    } catch (err: any) {
      console.error('Error renewing quote with TRM:', err);
      alert('Error al renovar la cotización: ' + (err?.message || ''));
    } finally {
      setIsRenewingTrm(false);
    }
  };

  const handleEditQuote = (quote: Quote) => {
    setSelectedClient(quote.clients || null);
    setClientSearchTerm(quote.clients?.document_number || quote.clients?.nit || '');
    
    // Attempt to parse observations if they are JSON
    let conditionData = {
      venta: { enabled: false, text: DEFAULT_CONDITIONS.venta },
      alquiler: { enabled: false, text: DEFAULT_CONDITIONS.alquiler },
      mantenimiento: { enabled: false, text: DEFAULT_CONDITIONS.mantenimiento }
    };
    let plainObservations = quote.observations || '';

    try {
      if (quote.observations?.startsWith('{')) {
        const parsed = JSON.parse(quote.observations);
        if (parsed.venta || parsed.alquiler || parsed.mantenimiento) {
          conditionData = {
            venta: parsed.venta || conditionData.venta,
            alquiler: parsed.alquiler || conditionData.alquiler,
            mantenimiento: parsed.mantenimiento || conditionData.mantenimiento
          };
          plainObservations = parsed.general || '';
        }
      }
    } catch (e) {
      console.warn("Failed to parse quote observations as JSON, treating as plain text.");
    }

    setQuoteForm({
      observations: plainObservations,
      discount_percentage: quote.discount_percentage.toString(),
      valid_until: quote.valid_until || '',
      conditions: conditionData
    });
    
    if (selectedQuoteId === quote.id) {
      setSelectedProducts(selectedQuoteItems.map(item => ({
        product: item.products,
        quantity: item.quantity,
        unit_price: item.unit_price,
        is_rental: item.is_rental,
        rental_days: item.rental_days
      })));
    }
    
    setIsCreateModalOpen(true);
    setIsEditMode(true);
  };

  const filteredQuotes = quotes.filter(q => {
    const search = searchTerm.toLowerCase();
    const matchesSearch = q.quote_number?.toLowerCase().includes(search) || 
           q.clients?.full_name?.toLowerCase().includes(search) ||
           q.clients?.company_name?.toLowerCase().includes(search) ||
           q.clients?.contact_person?.toLowerCase().includes(search);
    
    const matchesStatus = statusFilter === 'all' || q.status === statusFilter;
    const matchesUser = userFilter === 'all' || q.profiles?.full_name === userFilter;
    
    return matchesSearch && matchesStatus && matchesUser;
  });

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    statusFilter !== 'all' ||
    userFilter !== 'all';

  const handleGenerateReport = async () => {
    setIsGeneratingReport(true);
    try {
      const startMs = new Date(`${reportStartDate}T00:00:00`).getTime();
      const endMs = new Date(`${reportEndDate}T23:59:59`).getTime();

      let reportQuotes = [...filteredQuotes];
      if (!hasActiveFilters) {
        reportQuotes = reportQuotes.filter(q => {
          const createdMs = new Date(q.created_at).getTime();
          return createdMs >= startMs && createdMs <= endMs;
        });
      }

      reportQuotes.sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );

      if (reportQuotes.length === 0) {
        alert(
          hasActiveFilters
            ? 'No se encontraron cotizaciones que coincidan con los filtros aplicados.'
            : 'No se encontraron cotizaciones creadas en este rango de fechas.'
        );
        setIsGeneratingReport(false);
        return;
      }

      const quoteIds = reportQuotes.map(q => q.id);

      const { data: allItems, error: itemsError } = await supabase
        .from('quote_items')
        .select(`
          quote_id,
          quantity,
          unit_price,
          is_rental,
          rental_days,
          products (name, sku)
        `)
        .in('quote_id', quoteIds);

      if (itemsError) throw itemsError;

      const reportData = reportQuotes.map(quote => {
        const quoteItems = (allItems || []).filter(
          (item: any) => item.quote_id === quote.id
        );

        const productsStr = quoteItems
          .map((item: any) => {
            const prodName = item.products?.name || 'Producto';
            const rentalSuffix =
              item.is_rental && item.rental_days
                ? ` - ${item.rental_days} día(s) alquiler`
                : '';
            return `${prodName} (x${item.quantity}${rentalSuffix})`;
          })
          .join(' | ');

        const clientName =
          quote.clients?.company_name ||
          quote.clients?.full_name ||
          'Sin cliente';

        return {
          'Número de cotización': quote.quote_number,
          'Cliente': clientName,
          'Fecha': new Date(quote.created_at).toLocaleDateString('es-CO'),
          'Productos y cantidades': productsStr || 'Sin productos',
          'Valor': `$${formatCurrency(quote.total_amount)}`,
          'Estado': quote.status,
          'Creado por': quote.profiles?.full_name || 'Sistema',
        };
      });

      const ws = XLSX.utils.json_to_sheet(reportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Informe de Cotizaciones');

      ws['!cols'] = [
        { wch: 22 }, // Número de cotización
        { wch: 32 }, // Cliente
        { wch: 15 }, // Fecha
        { wch: 55 }, // Productos y cantidades
        { wch: 18 }, // Valor
        { wch: 15 }, // Estado
        { wch: 25 }, // Creado por
      ];

      XLSX.writeFile(
        wb,
        `Informe_Cotizaciones_${reportStartDate}_${reportEndDate}.xlsx`
      );
      setIsReportModalOpen(false);
    } catch (error) {
      console.error('Error generating quotes report:', error);
      alert('Hubo un error al generar el informe de cotizaciones.');
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const totalPages = Math.ceil(filteredQuotes.length / ITEMS_PER_PAGE);
  const paginatedQuotes = filteredQuotes.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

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
    <div className="flex flex-col h-full bg-slate-50">
      <header className="bg-white border-b border-slate-200 px-6 py-5 flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-black text-slate-900 font-display tracking-tight">Cotizaciones</h2>
          <p className="text-slate-500 text-sm font-medium">Genera y administra presupuestos para clientes.</p>
        </div>
        <div className="flex items-center gap-3">
          {(trm || loadingTrm) && (
            <div className="flex items-center gap-2 px-4 py-2 bg-emerald-50 border border-emerald-100 rounded-2xl text-emerald-700" title="USD TRM Aproximada">
              <span className="material-symbols-outlined text-[18px]">currency_exchange</span>
              <span className="text-xs font-black font-display tracking-tight">
                {loadingTrm ? '...' : `USD: $${formatCurrency(trm!)}`}
              </span>
            </div>
          )}
          <div className="hidden lg:flex">
            <button 
              onClick={handleOpenCreateModal}
              className="flex items-center justify-center gap-2 bg-primary text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm active:scale-95 hover:bg-primary-dark shadow-primary/20"
            >
              <span className="material-symbols-outlined text-[20px]">add</span>
              Crear Cotización
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 flex flex-col p-6 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {[
              { label: 'Pendientes', status: 'Pendiente', color: 'blue', icon: 'pending_actions' },
              { label: 'Aprobadas', status: 'Aprobada', color: 'emerald', icon: 'check_circle' },
              { label: 'Renovadas', status: 'Renovada', color: 'amber', icon: 'history' },
              { label: 'Canceladas', status: 'Cancelada', color: 'red', icon: 'cancel' }
            ].map((card) => {
              const count = filteredQuotes.filter(q => q.status === card.status).length;
              const colorClasses: any = {
                blue: { bg: 'bg-primary/5', text: 'text-primary' },
                emerald: { bg: 'bg-emerald-50', text: 'text-emerald-600' },
                amber: { bg: 'bg-amber-50', text: 'text-amber-600' },
                red: { bg: 'bg-red-50', text: 'text-red-600' }
              };
              return (
                <div 
                  key={card.status}
                  onClick={() => setStatusFilter(card.status)}
                  className={`bg-white p-5 rounded-xl border border-slate-200 flex items-start justify-between cursor-pointer transition-all hover:shadow-lg hover:border-primary/20 ${
                    statusFilter === card.status ? 'ring-2 ring-primary/10 border-primary/30 shadow-md scale-[1.02]' : 'shadow-sm'
                  }`}
                >
                  <div>
                    <p className="text-slate-500 text-sm font-medium mb-1 font-display">{card.label}</p>
                    <p className="text-3xl font-bold text-slate-900 font-display">{count}</p>
                  </div>
                  <div className={`size-9 rounded-xl flex items-center justify-center ${colorClasses[card.color].bg}`}>
                    <span className={`material-symbols-outlined text-[20px] ${colorClasses[card.color].text}`}>{card.icon}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Filters (Sync con Pedidos) */}
          <div className="flex flex-col gap-4 mb-6">
          {/* Mobile Filter Toggle */}
          <div className="lg:hidden mb-4 flex items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-200">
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

          <div className={`${isFiltersVisible ? 'flex flex-col' : 'hidden lg:flex'} lg:flex-row gap-3 mb-6 animate-in slide-in-from-top-2 duration-200`}>
              <div className="relative w-full lg:max-w-md">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <span className="material-symbols-outlined text-slate-400 text-[20px]">search</span>
                </div>
                <input 
                  type="text" 
                  placeholder="Buscar por número o cliente..."
                  className="block w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all text-sm font-display shadow-[0_4px_12px_rgba(0,0,0,0.15)] outline-none"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
              
              <div className="relative">
                <select 
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="appearance-none px-4 py-2.5 bg-white border border-slate-200 rounded-lg text-slate-600 text-sm font-medium hover:bg-slate-50 transition-colors shadow-[0_2px_4px_rgba(0,0,0,0.05)] font-display pr-10 outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="all">Todos los Estados</option>
                  <option value="Pendiente">Pendiente</option>
                  <option value="Aprobada">Aprobada</option>
                  <option value="Renovada">Renovada</option>
                  <option value="Cancelada">Cancelada</option>
                </select>
                <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">expand_more</span>
              </div>
              
              <div className="relative">
                <select 
                  value={userFilter}
                  onChange={(e) => setUserFilter(e.target.value)}
                  className="appearance-none px-4 py-2.5 bg-white border border-slate-200 rounded-lg text-slate-600 text-sm font-medium hover:bg-slate-50 transition-colors shadow-[0_2px_4px_rgba(0,0,0,0.05)] font-display pr-10 outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="all">Todas</option>
                  {Array.from(new Set(quotes.map(q => q.profiles?.full_name).filter(Boolean))).map(name => (
                    <option key={name as string} value={name as string}>{name as string}</option>
                  ))}
                </select>
                <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">expand_more</span>
              </div>

              <button
                onClick={() => setIsReportModalOpen(true)}
                className="flex items-center gap-2 px-4 py-2.5 bg-primary text-white rounded-lg text-sm font-bold hover:bg-primary-dark transition-all shadow-md font-display"
              >
                <span className="material-symbols-outlined text-[20px]">
                  analytics
                </span>
                Informe
              </button>
            </div>
          </div>

          {/* List */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider font-display">Número</th>
                  <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider font-display">Cliente</th>
                  <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider hidden md:table-cell font-display">Fecha</th>
                  <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider font-display text-right">Total</th>
                  <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider font-display">Estado</th>
                  <th className="p-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right pr-6 font-display"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr><td colSpan={6} className="px-6 py-10 text-center text-slate-400">Cargando...</td></tr>
                ) : paginatedQuotes.length === 0 ? (
                  <tr><td colSpan={6} className="p-10 text-center text-slate-400 font-display">No hay cotizaciones</td></tr>
                ) : (
                  paginatedQuotes.map(q => (
                    <tr 
                      key={q.id} 
                      className={`group hover:bg-slate-50 transition-colors cursor-pointer ${selectedQuoteId === q.id ? 'bg-primary/5 border-l-4 border-l-primary' : 'border-l-4 border-l-transparent'}`}
                      onClick={() => setSelectedQuoteId(q.id)}
                    >
                      <td className="p-4">
                        <span className="font-bold text-primary text-sm font-display group-hover:underline">{q.quote_number}</span>
                      </td>
                      <td className="p-4">
                        <div className="flex flex-col">
                          <div className="font-bold text-slate-900 font-display">{q.clients?.company_name || q.clients?.full_name}</div>
                          <div className="text-xs text-slate-500 font-display hidden sm:block">{q.clients?.email}</div>
                        </div>
                      </td>
                      <td className="p-4 hidden md:table-cell">
                        <span className="text-sm text-slate-600 font-display">{new Date(q.created_at).toLocaleDateString()}</span>
                      </td>
                      <td className="p-4 text-right">
                        <span className="font-bold text-slate-900 font-display">${formatCurrency(q.total_amount)}</span>
                      </td>
                      <td className="p-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold font-display border ${
                          q.status === 'Aprobada' ? 'bg-emerald-100 text-emerald-700 border-emerald-200' :
                          q.status === 'Renovada' ? 'bg-blue-100 text-blue-700 border-blue-200' :
                          q.status === 'Cancelada' ? 'bg-red-100 text-red-700 border-red-200' :
                          'bg-amber-100 text-amber-700 border-amber-200'
                        }`}>
                          <span className={`size-1.5 rounded-full ${
                            q.status === 'Aprobada' ? 'bg-emerald-500' :
                            q.status === 'Renovada' ? 'bg-blue-500' :
                            q.status === 'Cancelada' ? 'bg-red-500' :
                            'bg-amber-500'
                          }`}></span>
                          {q.status}
                        </span>
                      </td>
                      <td className="p-4 text-right">
                        <button className="p-2 text-slate-400 hover:text-primary transition-colors">
                          <span className={`material-symbols-outlined transition-all duration-300 ${selectedQuoteId === q.id ? 'text-primary translate-x-1' : ''}`}>
                            chevron_right
                          </span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
            
            {/* Pagination Controls */}
            {filteredQuotes.length > 0 && (
              <div className="bg-white px-4 py-3 flex items-center justify-between border-t border-slate-200 sm:px-6">
                <div className="flex-1 flex justify-between sm:hidden">
                  <button onClick={() => setCurrentPage(p => p - 1)} disabled={currentPage === 1} className="relative inline-flex items-center px-4 py-2 border border-slate-300 text-sm font-medium rounded-md text-slate-700 bg-white hover:bg-slate-50">Anterior</button>
                  <button onClick={() => setCurrentPage(p => p + 1)} disabled={currentPage === Math.ceil(filteredQuotes.length / ITEMS_PER_PAGE)} className="ml-3 relative inline-flex items-center px-4 py-2 border border-slate-300 text-sm font-medium rounded-md text-slate-700 bg-white hover:bg-slate-50">Siguiente</button>
                </div>
                <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm text-slate-700">
                      Mostrando <span className="font-medium">{(currentPage - 1) * ITEMS_PER_PAGE + 1}</span> a <span className="font-medium">{Math.min(currentPage * ITEMS_PER_PAGE, filteredQuotes.length)}</span> de <span className="font-medium">{filteredQuotes.length}</span> resultados
                    </p>
                  </div>
                  {totalPages > 1 && (
                    <div>
                      <nav className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px" aria-label="Pagination">
                        <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="relative inline-flex items-center px-2 py-2 rounded-l-md border border-slate-300 bg-white text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50">
                          <span className="material-symbols-outlined text-[20px]">chevron_left</span>
                        </button>
                        {getPaginationPages(currentPage, totalPages).map((page, idx) =>
                          page === '...' ? (
                            <span
                              key={`quote-ellipsis-${idx}`}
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
            )}
          </div>
        </div>

        {/* Details Panel Sidebar */}
        <aside 
          className={`bg-white border-l border-slate-200 transition-all duration-300 ease-in-out flex flex-col overflow-hidden shadow-2xl ${
            selectedQuoteId ? "w-full lg:w-[450px] opacity-100" : "w-0 opacity-0 border-none"
          }`}
        >
          {!selectedQuoteId ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-white lg:min-w-[450px]">
              <span className="material-symbols-outlined text-5xl text-slate-200 mb-4">description</span>
              <p className="text-slate-500 font-display">Selecciona una cotización para ver sus detalles.</p>
            </div>
          ) : (
            <div className="flex flex-col min-h-full relative">
              {/* Botón de Cierre */}
              <button 
                onClick={() => setSelectedQuoteId(null)}
                className="absolute top-6 right-6 size-10 flex items-center justify-center text-slate-400 hover:text-red-500 transition-all z-20"
                title="Cerrar detalles"
              >
                <span className="material-symbols-outlined text-[28px]">close</span>
              </button>

              {/* Sidebar Header */}
              <div className="p-8 border-b border-slate-100 flex justify-between items-center sticky top-0 bg-white z-10 pr-24">
                <div className="flex flex-col">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400 font-display">Detalle de Cotización</span>
                  <h3 className="text-xl font-bold text-slate-900 font-display mt-0.5">
                    {quotes.find(q => q.id === selectedQuoteId)?.quote_number}
                  </h3>
                </div>
                <div className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border ${
                  quotes.find(q => q.id === selectedQuoteId)?.status === 'Aprobada' ? 'bg-emerald-100 text-emerald-700 border-emerald-200' :
                  quotes.find(q => q.id === selectedQuoteId)?.status === 'Renovada' ? 'bg-blue-100 text-blue-700 border-blue-200' :
                  quotes.find(q => q.id === selectedQuoteId)?.status === 'Cancelada' ? 'bg-red-100 text-red-700 border-red-200' :
                  'bg-amber-100 text-amber-700 border-amber-200'
                }`}>
                  {quotes.find(q => q.id === selectedQuoteId)?.status}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-8">
                {loadingItems ? (
                  <div className="text-center text-slate-400 py-10">Cargando ítems...</div>
                ) : (
                  <>
                    {/* Client Profile */}
                    <div className="flex items-center gap-4">
                      <div className="size-16 rounded-2xl bg-primary/10 flex items-center justify-center text-primary border-2 border-primary/20">
                        <span className="material-symbols-outlined text-3xl">person</span>
                      </div>
                      <div className="flex-1">
                        <h4 className="font-bold text-lg text-slate-900 font-display leading-tight">
                          {quotes.find(q => q.id === selectedQuoteId)?.clients?.company_name || quotes.find(q => q.id === selectedQuoteId)?.clients?.full_name}
                        </h4>
                        <p className="text-xs text-slate-500 font-display flex items-center gap-1.5 mt-0.5">
                          <span className="material-symbols-outlined text-sm font-bold">id_card</span>
                          {quotes.find(q => q.id === selectedQuoteId)?.clients?.document_type}: {quotes.find(q => q.id === selectedQuoteId)?.clients?.document_number || quotes.find(q => q.id === selectedQuoteId)?.clients?.nit}
                        </p>
                      </div>
                    </div>

                    {/* Contact Data Grid */}
                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 font-display">Celular</p>
                        <p className="text-sm font-bold text-slate-900 font-display break-all">
                          {quotes.find(q => q.id === selectedQuoteId)?.clients?.phone || 'No registrado'}
                        </p>
                      </div>
                      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 font-display">Correo</p>
                        <p className="text-sm font-bold text-slate-900 font-display break-all">
                          {quotes.find(q => q.id === selectedQuoteId)?.clients?.email || 'No registrado'}
                        </p>
                      </div>
                    </div>

                    {/* Vigencia y Observaciones */}
                    <div className="space-y-4">
                      {quotes.find(q => q.id === selectedQuoteId)?.valid_until && (
                        <div className="bg-amber-50 p-4 rounded-xl border border-amber-100 flex items-center gap-3">
                          <span className="material-symbols-outlined text-amber-600">event_available</span>
                          <div>
                            <p className="text-xs font-bold text-amber-600 uppercase tracking-wider font-display leading-none mb-1">Válida hasta</p>
                            <p className="text-sm font-black text-amber-700 font-display">
                              {new Date(quotes.find(q => q.id === selectedQuoteId)?.valid_until + 'T12:00:00').toLocaleDateString()}
                            </p>
                          </div>
                        </div>
                      )}

                    </div>

                    {/* Atribución */}
                    <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 flex items-center gap-3">
                      <div className="size-10 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                        <span className="material-symbols-outlined text-xl">person_edit</span>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-blue-400 uppercase tracking-widest leading-none mb-1">Creado por</p>
                        <p className="text-sm font-bold text-blue-900 font-display">
                          {quotes.find(q => q.id === selectedQuoteId)?.profiles?.full_name || 'Sistema'}
                        </p>
                        <p className="text-[10px] font-medium text-blue-500 font-display">
                          {quotes.find(q => q.id === selectedQuoteId)?.profiles?.role || 'Admin'}
                        </p>
                      </div>
                    </div>

                    {/* Purchase Details (Products) */}
                    <div className="pt-2">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-relaxed mb-4 font-display">Productos Cotizados</h4>
                      <div className="space-y-4">
                        {selectedQuoteItems.map((item, idx) => {
                          const itemImgUrl = getFirstProductImage(item.products?.image_urls);
                          return (
                          <div key={idx} className="flex gap-3 items-center">
                            <div className="size-11 bg-slate-100 rounded-lg flex items-center justify-center text-slate-400 relative overflow-hidden flex-shrink-0 group">
                              {itemImgUrl ? (
                                <Image 
                                  src={itemImgUrl} 
                                  alt={item.products?.name || 'Producto'} 
                                  fill 
                                  sizes="44px"
                                  className="object-cover" 
                                />
                              ) : (
                                <span className="material-symbols-outlined">inventory_2</span>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-bold text-slate-900 truncate font-display">{item.products?.name || 'Producto desconocido'}</p>
                                {item.is_rental && (
                                  <span className="px-1.5 py-0.5 bg-purple-100 text-purple-600 text-[9px] font-black rounded uppercase tracking-widest flex-shrink-0">
                                    Alquiler
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 font-display mt-0.5">
                                {item.quantity} x ${formatCurrency(item.unit_price)} {item.is_rental && item.rental_days ? `x ${item.rental_days} días` : ''}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-sm font-bold text-slate-900 font-display">
                                ${formatCurrency(item.quantity * item.unit_price * (item.is_rental && item.rental_days ? item.rental_days : 1))}
                              </p>
                            </div>
                          </div>
                          );
                        })}
                        
                        <div className="pt-6 border-t border-slate-100 space-y-2">
                          <div className="flex justify-between text-sm text-slate-500 font-display">
                            <span>Subtotal</span>
                            <span>${formatCurrency(quotes.find(q => q.id === selectedQuoteId)?.subtotal || 0)}</span>
                          </div>
                          {parseFloat(quotes.find(q => q.id === selectedQuoteId)?.discount_percentage?.toString() || '0') > 0 && (
                            <div className="flex justify-between text-sm text-emerald-600 font-display font-medium">
                              <span>Descuento ({quotes.find(q => q.id === selectedQuoteId)?.discount_percentage}%)</span>
                              <span>-${formatCurrency(((quotes.find(q => q.id === selectedQuoteId)?.subtotal || 0) * (quotes.find(q => q.id === selectedQuoteId)?.discount_percentage || 0)) / 100)}</span>
                            </div>
                          )}
                          <div className="flex justify-between items-center pt-2 border-t border-slate-100 mt-2">
                            <span className="text-xs font-bold text-slate-900 font-display uppercase tracking-wider">Total Final</span>
                            <span className="text-2xl font-black text-primary font-display">${formatCurrency(quotes.find(q => q.id === selectedQuoteId)?.total_amount || 0)}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="grid grid-cols-2 gap-3 pt-4">
                      {/* Read-only Warning */}
                      {(() => {
                        const q = quotes.find(q => q.id === selectedQuoteId);
                        const canModify = currentUserProfile?.role === 'Admin' || q?.created_by_id === currentUserProfile?.id;
                        if (!canModify) return (
                          <div className="col-span-2 mb-2 p-3 bg-amber-50 border border-amber-100 rounded-xl flex items-center gap-3">
                            <span className="material-symbols-outlined text-amber-500 text-sm">lock</span>
                            <p className="text-[11px] font-medium text-amber-700 font-display">
                              Solo el creadora de esta cotización o un administrador pueden realizar modificaciones.
                            </p>
                          </div>
                        );
                        return null;
                      })()}

                      {/* Contact Dropdown */}
                      <div className="relative col-span-2" ref={contactMenuRef}>
                        <button 
                          onClick={() => setIsContactMenuOpen(!isContactMenuOpen)}
                          className="w-full flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white p-3.5 rounded-xl font-bold text-sm transition-all shadow-sm shadow-emerald-200 font-display"
                        >
                          <span className="material-symbols-outlined text-[20px]">chat</span>
                          <span>Contactar Cliente</span>
                          <span className="material-symbols-outlined text-sm">expand_more</span>
                        </button>
                        {isContactMenuOpen && (
                          <div className="absolute bottom-full left-0 w-full mb-2 bg-white border border-slate-200 rounded-xl shadow-xl z-20 overflow-hidden animate-in fade-in slide-in-from-bottom-2">
                            <button
                              onClick={() => {
                                const q = quotes.find(q => q.id === selectedQuoteId);
                                const phone = q?.clients?.phone;
                                if (phone) window.open(`https://wa.me/57${phone.replace(/\D/g, '')}`, '_blank');
                                else alert('No hay teléfono registrado');
                                setIsContactMenuOpen(false);
                              }}
                              className="w-full text-left px-4 py-3 text-sm font-bold text-emerald-600 hover:bg-emerald-50 flex items-center gap-3 transition-colors border-b border-slate-100"
                            >
                              <span className="material-symbols-outlined text-[20px]">chat</span>
                              WhatsApp ({quotes.find(q => q.id === selectedQuoteId)?.clients?.phone || 'Sin número'})
                            </button>
                            <button
                              onClick={() => {
                                const q = quotes.find(q => q.id === selectedQuoteId);
                                const email = q?.clients?.email;
                                if (email) window.open(`mailto:${email}`, '_blank');
                                else alert('No hay correo registrado');
                                setIsContactMenuOpen(false);
                              }}
                              className="w-full text-left px-4 py-3 text-sm font-bold text-primary hover:bg-primary/5 flex items-center gap-3 transition-colors"
                            >
                              <span className="material-symbols-outlined text-[20px]">mail</span>
                              Correo ({quotes.find(q => q.id === selectedQuoteId)?.clients?.email || 'Sin correo'})
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Status Dropdown */}
                      {(() => {
                        const q = quotes.find(q => q.id === selectedQuoteId);
                        const canModify = currentUserProfile?.role === 'Admin' || q?.created_by_id === currentUserProfile?.id;
                        if (!canModify) return null;
                        
                        return (
                          <div className="relative" ref={statusMenuRef}>
                            <button 
                              onClick={() => setIsStatusMenuOpen(!isStatusMenuOpen)}
                              className="w-full flex items-center justify-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 p-3.5 rounded-xl font-bold text-sm transition-all shadow-sm font-display"
                            >
                              <span className="material-symbols-outlined text-[20px]">sync</span>
                              <span>Estado</span>
                            </button>
                            {isStatusMenuOpen && (
                              <div className="absolute bottom-full left-0 w-full mb-2 bg-white border border-slate-200 rounded-xl shadow-xl z-20 overflow-hidden">
                                {['Pendiente', 'Aprobada', 'Renovada', 'Cancelada'].map((status) => (
                                  <button
                                    key={status}
                                    onClick={() => {
                                      handleStatusChange(selectedQuoteId, status);
                                      setIsStatusMenuOpen(false);
                                    }}
                                    className={`w-full text-left px-4 py-2.5 text-sm font-medium hover:bg-slate-50 transition-colors ${quotes.find(q => q.id === selectedQuoteId)?.status === status ? 'text-primary bg-primary/5' : 'text-slate-600'}`}
                                  >
                                    {status}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {(() => {
                        const q = quotes.find(q => q.id === selectedQuoteId);
                        const canModify = currentUserProfile?.role === 'Admin' || q?.created_by_id === currentUserProfile?.id;
                        if (!canModify) return null;

                        return (
                          <>
                            <button 
                              onClick={() => {
                                const q = quotes.find(q => q.id === selectedQuoteId);
                                if (q) handleEditQuote(q);
                              }}
                              className="w-full flex items-center justify-center gap-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 p-3.5 rounded-xl font-bold text-sm transition-all shadow-sm font-display"
                            >
                              <span className="material-symbols-outlined text-[20px]">edit</span>
                            </button>
                            {selectedQuoteItems.some(item => Number(item.products?.price_usd) > 0) && (
                              <button
                                onClick={() => handleRenewQuoteFromSidebar(selectedQuoteId)}
                                disabled={isRenewingTrm}
                                className="col-span-2 w-full flex items-center justify-center gap-2 px-3 py-3 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-bold transition-all shadow-sm font-display disabled:opacity-50"
                                title="Recalcula los precios de productos en USD con la TRM actual y renueva la vigencia por 3 días hábiles"
                              >
                                <span className="material-symbols-outlined text-[18px]">currency_exchange</span>
                                {isRenewingTrm
                                  ? 'Actualizando con dólar...'
                                  : `Renovar con dólar hoy${trm ? ` ($${formatCurrency(trm)})` : ''}`}
                              </button>
                            )}
                            <button 
                              onClick={() => window.location.href = `/admin/pedidos?create=true&fromQuote=${selectedQuoteId}`}
                              className="col-span-2 w-full flex items-center justify-center gap-2 px-3 py-3.5 bg-primary hover:bg-primary-dark text-white rounded-xl text-sm font-bold transition-all shadow-lg shadow-primary/20 font-display mt-2"
                            >
                              <span className="material-symbols-outlined text-[20px]">shopping_cart_checkout</span>
                              Convertir a Pedido
                            </button>
                          </>
                        );
                      })()}

                      <button 
                        onClick={async () => {
                          const quote = quotes.find(q => q.id === selectedQuoteId);
                          if (quote) {
                            const { generateQuotePDF } = await import('@/lib/pdf-generator');
                            const creatorProfile = quote.profiles 
                              ? (Array.isArray(quote.profiles) ? quote.profiles[0] : quote.profiles)
                              : currentUserProfile;

                            await generateQuotePDF({
                              quote,
                              items: selectedQuoteItems,
                              advisor: creatorProfile,
                              customDescriptions: Object.keys(pdfDescriptions).length > 0 ? pdfDescriptions : undefined
                            });
                          }
                        }}
                        className="col-span-2 w-full flex items-center justify-center gap-2 px-3 py-3.5 bg-white border border-slate-200 hover:bg-primary/5 hover:border-primary/20 hover:text-primary hover:shadow-md hover:scale-[1.01] text-slate-700 rounded-xl text-sm font-bold transition-all shadow-sm font-display mt-2"
                      >
                        <span className="material-symbols-outlined text-[20px]">picture_as_pdf</span>
                        Descargar PDF
                      </button>

                      {(() => {
                        const q = quotes.find(q => q.id === selectedQuoteId);
                        const canModify = currentUserProfile?.role === 'Admin' || q?.created_by_id === currentUserProfile?.id;
                        if (!canModify) return null;

                        return (
                          <button 
                            onClick={() => handleDeleteQuote(selectedQuoteId)}
                            className="col-span-2 w-full flex items-center justify-center gap-2 px-3 py-2 text-red-400 hover:text-red-600 text-xs font-bold transition-colors font-display"
                          >
                            Eliminar Cotización
                          </button>
                        );
                      })()}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Create Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col animate-in zoom-in duration-300 overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h2 className="text-xl font-bold text-slate-900">Nueva Cotización</h2>
                <button onClick={() => setIsCreateModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                  <span className="material-symbols-outlined">close</span>
                </button>
            </div>

            <div className="flex-1 overflow-y-auto p-8 space-y-8">
              {/* CLIENT SEARCH SECTION */}
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <h3 className="text-lg font-bold text-slate-900 font-display uppercase tracking-wider text-xs">Información del Cliente</h3>
                  <span className="text-[10px] font-black text-primary bg-primary/10 px-2 py-0.5 rounded uppercase tracking-widest">{nextQuoteNumber}</span>
                </div>
                <div className="flex gap-3 relative">
                  <div className="flex-1 relative">
                    <input
                      type="text"
                      placeholder="Buscar por número de NIT o Documento..."
                      value={clientSearchTerm}
                      onChange={(e) => setClientSearchTerm(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none font-display"
                    />
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">person_search</span>
                  </div>
                  <button
                    onClick={() => {
                      fetchClients(clientSearchTerm);
                      setIsClientSearchModalOpen(true);
                    }}
                    className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold transition-colors font-display flex items-center gap-2 text-sm shadow-lg shadow-slate-200"
                  >
                    <span className="material-symbols-outlined text-[20px]">search</span>
                    Buscar
                  </button>
                </div>
              </div>

              {selectedClient ? (
                <div className="animate-in fade-in slide-in-from-top-2 duration-300">
                  <div className="p-5 bg-primary/5 border border-primary/10 rounded-2xl flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="size-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary border border-primary/20 shadow-inner">
                        <span className="material-symbols-outlined text-2xl">person</span>
                      </div>
                      <div>
                        <h4 className="font-bold text-slate-900 font-display">
                          {selectedClient.company_name || selectedClient.full_name}
                        </h4>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-xs text-slate-500 font-display">{selectedClient.document_type}: {selectedClient.document_number}</span>
                          <span className="size-1 rounded-full bg-slate-300"></span>
                          <span className="text-xs text-slate-500 font-display">{selectedClient.email}</span>
                        </div>
                      </div>
                    </div>
                    <button 
                      onClick={() => setSelectedClient(null)} 
                      className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                      title="Cambiar cliente"
                    >
                      <span className="material-symbols-outlined text-[20px]">cached</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="py-10 border-2 border-dashed border-slate-100 rounded-2xl text-center">
                  <span className="material-symbols-outlined text-slate-200 text-5xl mb-3">account_circle</span>
                  <p className="text-slate-400 text-sm font-display">No hay un cliente seleccionado</p>
                </div>
              )}

              {/* PRODUCTS SECTION */}
              <div className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-900 font-display uppercase tracking-wider text-xs">Productos y Equipos</h3>
                  <div className="flex items-center gap-2">
                    {isEditMode && selectedProducts.some(item => Number(item.product?.price_usd) > 0) && (
                      <button
                        type="button"
                        onClick={handleUpdateModalPricesWithTrm}
                        disabled={isRenewingTrm}
                        className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-3 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 disabled:opacity-50"
                        title="Recalcular precios unitarios de productos en USD con el dólar actual"
                      >
                        <span className="material-symbols-outlined text-[16px]">currency_exchange</span>
                        {isRenewingTrm
                          ? 'Actualizando...'
                          : `Renovar con dólar hoy${trm ? ` ($${formatCurrency(trm)})` : ''}`}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        fetchProducts();
                        setIsProductSearchModalOpen(true);
                      }}
                      className="bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-xl font-bold text-xs transition-all shadow-lg shadow-primary/20 flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[18px]">add</span>
                      Agregar Productos
                    </button>
                  </div>
                </div>

                {selectedProducts.length > 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50/50 border-b border-slate-100">
                          <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Producto</th>
                          <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Cantidad</th>
                          <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Días</th>
                          <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Unitario</th>
                          <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Subtotal</th>
                          <th className="p-4"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedProducts.map((item, idx) => (
                          <React.Fragment key={item.product.id}>
                          <tr className="group hover:bg-slate-50/50 transition-colors">
                            <td className="p-4">
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <p className="text-sm font-bold text-slate-900 line-clamp-1">{item.product.name}</p>
                                  <button
                                    onClick={() => {
                                      if (editingDescIdx === idx) {
                                        setEditingDescIdx(null);
                                      } else {
                                        setEditingDescIdx(idx);
                                        if (pdfDescriptions[idx] === undefined) {
                                          setPdfDescriptions(prev => ({
                                            ...prev,
                                            [idx]: (item.product as any)?.description || ''
                                          }));
                                        }
                                      }
                                    }}
                                    className={`flex-shrink-0 p-0.5 rounded-md transition-all ${editingDescIdx === idx ? 'text-primary bg-primary/10' : 'text-slate-300 hover:text-primary hover:bg-primary/5'}`}
                                    title="Editar descripción para PDF"
                                  >
                                    <span className="material-symbols-outlined text-[14px]">edit_note</span>
                                  </button>
                                </div>
                                <p className="text-[10px] text-slate-400 font-mono tracking-tighter uppercase">{item.product.sku}</p>
                                {/* Indicador de descripción personalizada */}
                                {pdfDescriptions[idx] !== undefined && editingDescIdx !== idx && (
                                  <p className="text-[9px] text-primary mt-0.5 flex items-center gap-0.5 font-medium">
                                    <span className="material-symbols-outlined text-[10px]">edit_note</span>
                                    Descripción personalizada para PDF
                                  </p>
                                )}
                              </div>
                            </td>
                            <td className="p-4">
                              <div className="flex items-center justify-center border border-slate-200 rounded-xl w-fit mx-auto overflow-hidden bg-white shadow-sm">
                                <button
                                  onClick={() => handleQuantityChange(item.product.id, item.quantity - 1)}
                                  className="px-2 py-1.5 hover:bg-slate-50 text-slate-400 hover:text-slate-600 transition-colors"
                                >
                                  <span className="material-symbols-outlined text-[18px]">remove</span>
                                </button>
                                <span className="px-3 py-1.5 text-xs font-black text-slate-900 border-x border-slate-100 min-w-[32px] text-center">
                                  {item.quantity}
                                </span>
                                <button
                                  onClick={() => handleQuantityChange(item.product.id, item.quantity + 1)}
                                  className="px-2 py-1.5 hover:bg-slate-50 text-slate-400 hover:text-slate-600 transition-colors"
                                >
                                  <span className="material-symbols-outlined text-[18px]">add</span>
                                </button>
                              </div>
                            </td>
                            <td className="p-4">
                              <div className="flex justify-center">
                                {item.is_rental ? (
                                  <div className="flex items-center justify-center border border-slate-200 rounded-xl w-fit mx-auto overflow-hidden bg-white shadow-sm">
                                    <button
                                      onClick={() => handleRentalDaysChange(item.product.id, (item.rental_days || 1) - 1)}
                                      className="px-2 py-1.5 hover:bg-slate-50 text-slate-400 hover:text-slate-600 transition-colors"
                                    >
                                      <span className="material-symbols-outlined text-[18px]">remove</span>
                                    </button>
                                    <span className="px-3 py-1.5 text-xs font-black text-slate-900 border-x border-slate-100 min-w-[32px] text-center">
                                      {item.rental_days || 1}
                                    </span>
                                    <button
                                      onClick={() => handleRentalDaysChange(item.product.id, (item.rental_days || 1) + 1)}
                                      className="px-2 py-1.5 hover:bg-slate-50 text-slate-400 hover:text-slate-600 transition-colors"
                                    >
                                      <span className="material-symbols-outlined text-[18px]">add</span>
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-400">N/A</span>
                                )}
                              </div>
                            </td>
                            <td className="p-4 text-right">
                              <span className="text-sm font-bold text-slate-500">${formatCurrency(item.unit_price)}</span>
                            </td>
                            <td className="p-4 text-right">
                              <span className="text-sm font-black text-slate-900">
                                ${formatCurrency(item.unit_price * item.quantity * (item.is_rental && item.rental_days ? item.rental_days : 1))}
                              </span>
                            </td>
                            <td className="p-4 text-right">
                              <button
                                onClick={() => handleQuantityChange(item.product.id, 0)}
                                className="size-8 flex items-center justify-center text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                              >
                                <span className="material-symbols-outlined text-[18px]">delete</span>
                              </button>
                            </td>
                          </tr>
                          {/* Fila expandible del editor de descripción — ocupa todo el ancho */}
                          {editingDescIdx === idx && (
                            <tr className="bg-slate-50/30">
                              <td colSpan={6} className="px-4 pb-4 pt-2 animate-in fade-in slide-in-from-top-1 duration-200">
                                <div className="flex items-center gap-2 mb-2">
                                  <span className="material-symbols-outlined text-primary text-[14px]">edit_note</span>
                                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Descripción para PDF — {item.product.name}</span>
                                </div>
                                <textarea
                                  rows={5}
                                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-[12px] focus:ring-2 focus:ring-primary outline-none font-mono leading-relaxed text-slate-700 resize-none"
                                  placeholder="Descripción personalizada para el PDF..."
                                  value={pdfDescriptions[idx] ?? ((item.product as any)?.description || '')}
                                  onChange={e => setPdfDescriptions(prev => ({ ...prev, [idx]: e.target.value }))}
                                />
                                <div className="flex items-center justify-between mt-1.5">
                                  <p className="text-[9px] text-slate-400 flex items-center gap-1">
                                    <span className="material-symbols-outlined text-[12px]">format_bold</span>
                                    Usa <code className="bg-slate-100 px-1 rounded text-[9px] font-mono">**texto**</code> para <strong>negrilla</strong> en el PDF
                                  </p>
                                  <div className="flex items-center gap-2">
                                    {pdfDescriptions[idx] !== undefined && (
                                      <button
                                        onClick={() => {
                                          setPdfDescriptions(prev => {
                                            const next = { ...prev };
                                            delete next[idx];
                                            return next;
                                          });
                                        }}
                                        className="text-[10px] text-amber-600 hover:text-amber-700 font-bold px-2 py-1 rounded-lg hover:bg-amber-50 transition-colors"
                                      >
                                        Restaurar original
                                      </button>
                                    )}
                                    <button
                                      onClick={() => setEditingDescIdx(null)}
                                      className="text-[10px] text-white bg-primary hover:bg-primary-dark font-bold px-3 py-1 rounded-lg transition-colors"
                                    >
                                      Listo
                                    </button>
                                  </div>
                                </div>
                                <p className="text-[9px] text-amber-500 mt-1 flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[11px]">info</span>
                                  Este cambio solo aplica al PDF, no modifica el producto original.
                                </p>
                              </td>
                            </tr>
                          )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="py-10 border-2 border-dashed border-slate-100 rounded-2xl text-center">
                    <span className="material-symbols-outlined text-slate-200 text-5xl mb-3">shopping_cart</span>
                    <p className="text-slate-400 text-sm font-display">Agregue productos a la cotización</p>
                  </div>
                )}
              </div>

              {/* OBSERVATIONS & TOTALS ROW */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-4 border-t border-slate-100">
                <div className="space-y-6">
                  <div>
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Vigencia de la Cotización</label>
                    <div className="relative group">
                      <input 
                        type="date"
                        className="w-full p-4 pr-12 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:ring-2 focus:ring-primary focus:bg-white outline-none font-display transition-all cursor-pointer appearance-none"
                        value={quoteForm.valid_until}
                        onChange={e => setQuoteForm({...quoteForm, valid_until: e.target.value})}
                      />
                      <span className="material-symbols-outlined absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none group-hover:text-primary transition-colors">calendar_today</span>
                    </div>
                  </div>
                  <div className="space-y-6">
                    {/* Nota */}
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Nota</label>
                      <textarea 
                        rows={2}
                        className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:ring-2 focus:ring-primary outline-none resize-none font-display placeholder:text-slate-300"
                        placeholder="Comentarios adicionales no incluidos en las condiciones automáticas..."
                        value={quoteForm.observations}
                        onChange={e => setQuoteForm({...quoteForm, observations: e.target.value})}
                      />
                      <p className="text-[9px] text-slate-400 mt-1 flex items-center gap-1">
                        <span className="material-symbols-outlined text-[12px]">format_bold</span>
                        Usa <code className="bg-slate-100 px-1 rounded text-[9px] font-mono">**texto**</code> para <strong>negrilla</strong> en el PDF
                      </p>
                    </div>

                    {/* Commercial Agreements Sections */}
                    <div className="space-y-3">
                      <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Acuerdos Comerciales (PDF)</h3>
                      
                      {(['venta', 'alquiler', 'mantenimiento'] as const).map((id) => (
                        <div 
                          key={id} 
                          className={`border rounded-2xl transition-all overflow-hidden ${quoteForm.conditions[id].enabled ? 'border-primary/30 shadow-md ring-4 ring-primary/5' : 'border-slate-100 bg-white'}`}
                        >
                          <div 
                            className={`p-4 flex items-center justify-between cursor-pointer group transition-colors ${quoteForm.conditions[id].enabled ? 'bg-primary/5' : 'hover:bg-slate-50'}`}
                            onClick={() => setQuoteForm({
                              ...quoteForm,
                              conditions: {
                                ...quoteForm.conditions,
                                [id]: {
                                  ...quoteForm.conditions[id],
                                  enabled: !quoteForm.conditions[id].enabled
                                }
                              }
                            })}
                          >
                            <div className="flex items-center gap-3">
                              <div className={`size-5 rounded-lg flex items-center justify-center border-2 transition-all ${quoteForm.conditions[id].enabled ? 'bg-primary border-primary scale-110' : 'border-slate-200 scale-100'}`}>
                                {quoteForm.conditions[id].enabled && <span className="material-symbols-outlined text-white text-[14px] font-black">check</span>}
                              </div>
                              <span className={`text-[10px] font-black tracking-widest transition-colors ${quoteForm.conditions[id].enabled ? 'text-primary' : 'text-slate-400'}`}>
                                ACUERDOS COMERCIALES DE: {id === 'venta' ? 'SUMINISTRO' : id.toUpperCase()}
                              </span>
                            </div>
                            <span className={`material-symbols-outlined transition-all ${quoteForm.conditions[id].enabled ? 'text-primary rotate-180' : 'text-slate-300 group-hover:text-slate-400'}`}>
                              expand_more
                            </span>
                          </div>
                          
                          {quoteForm.conditions[id].enabled && (
                            <div className="px-4 pb-4 animate-in fade-in slide-in-from-top-1 duration-200">
                              <textarea 
                                rows={8}
                                className="w-full p-4 bg-white border border-slate-200 rounded-xl text-[11px] focus:ring-2 focus:ring-primary outline-none font-mono leading-relaxed text-slate-700"
                                value={quoteForm.conditions[id].text}
                                onChange={e => {
                                  e.stopPropagation();
                                  setQuoteForm({
                                    ...quoteForm,
                                    conditions: {
                                      ...quoteForm.conditions,
                                      [id]: {
                                        ...quoteForm.conditions[id],
                                        text: e.target.value
                                      }
                                    }
                                  });
                                }}
                                onClick={e => e.stopPropagation()}
                              />
                              <p className="text-[9px] text-slate-400 mt-1.5 flex items-center gap-1">
                                <span className="material-symbols-outlined text-[12px]">format_bold</span>
                                Usa <code className="bg-slate-100 px-1 rounded text-[9px] font-mono">**texto**</code> para <strong>negrilla</strong> en el PDF
                              </p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="bg-slate-50/50 p-6 rounded-2xl border border-slate-100 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-emerald-500">sell</span>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Descuento Comercial</label>
                    </div>
                    <div className="flex items-center bg-white border border-slate-200 rounded-xl px-3 py-1 shadow-sm">
                      <input 
                        type="number" 
                        className="w-12 py-1 bg-transparent text-sm text-center font-black text-emerald-600 outline-none"
                        value={quoteForm.discount_percentage}
                        onChange={e => setQuoteForm({...quoteForm, discount_percentage: e.target.value})}
                        min="0"
                        max="100"
                      />
                      <span className="text-xs font-bold text-slate-400">%</span>
                    </div>
                  </div>
                  <div className="space-y-2 pt-4 border-t border-slate-200/60">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500 font-display">Subtotal Bruto</span>
                      <span className="font-bold text-slate-700 font-display">${formatCurrency(calculateSubtotal())}</span>
                    </div>
                    <div className="flex justify-between text-sm text-emerald-600">
                      <span className="font-display font-medium">Descuento Aplicado</span>
                      <span className="font-bold font-display">-${formatCurrency((calculateSubtotal() * parseFloat(quoteForm.discount_percentage || '0')) / 100)}</span>
                    </div>
                    <div className="flex justify-between text-xl font-black text-slate-900 pt-3 border-t border-slate-200/60">
                      <span className="font-display">Total Final</span>
                      <span className="font-display text-primary">${formatCurrency(calculateTotal())}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-slate-100 bg-slate-50/50 flex gap-4">
              <button 
                onClick={() => setIsCreateModalOpen(false)}
                className="flex-1 px-4 py-3 border border-slate-200 text-slate-600 rounded-xl font-bold bg-white hover:bg-slate-100 transition-colors"
                disabled={isSubmitting}
              >
                Cancelar
              </button>
              <button 
                onClick={handleSubmitQuote}
                className="flex-1 px-4 py-3 bg-primary text-white rounded-xl font-bold hover:bg-primary-dark shadow-lg shadow-primary/20 transition-all disabled:opacity-50"
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Guardando...' : 'Generar Cotización'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLIENT SEARCH MODAL */}
      {isClientSearchModalOpen && (
        <div className="fixed inset-0 bg-slate-900/80 z-[60] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col animate-in zoom-in duration-300">
            <div className="p-6 border-b border-slate-200 flex justify-between items-center bg-slate-50/50">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined">person_search</span>
                </div>
                <h3 className="text-xl font-bold text-slate-900 font-display">Seleccionar Cliente</h3>
              </div>
              <button 
                onClick={() => setIsClientSearchModalOpen(false)} 
                className="p-2 rounded-full hover:bg-slate-200 text-slate-400 transition-colors"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="p-6">
              <div className="relative">
                <input
                  type="text"
                  placeholder="Buscar por nombre, NIT o correo..."
                  value={clientSearchTerm}
                  onChange={(e) => {
                    setClientSearchTerm(e.target.value);
                    fetchClients(e.target.value);
                  }}
                  className="w-full pl-12 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none font-display shadow-inner"
                  autoFocus
                />
                <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">search</span>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-6 pb-6 custom-scrollbar">
              <div className="grid grid-cols-1 gap-3">
                {clients.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 font-display">
                    No se encontraron clientes
                  </div>
                ) : (
                  clients.map((client) => (
                    <div
                      key={client.id}
                      onClick={() => handleSelectClient(client)}
                      className="p-4 border border-slate-100 rounded-2xl hover:bg-primary/5 hover:border-primary/20 cursor-pointer transition-all group active:scale-[0.98]"
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="font-bold text-slate-900 group-hover:text-primary transition-colors font-display">
                            {client.company_name || client.full_name}
                          </p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-xs font-bold text-slate-400 uppercase tracking-tighter">{client.document_type}: {client.document_number}</span>
                            <span className="size-1 rounded-full bg-slate-200"></span>
                            <span className="text-xs text-slate-500 font-display">{client.email}</span>
                          </div>
                        </div>
                        <span className="material-symbols-outlined text-slate-200 group-hover:text-primary group-hover:translate-x-1 transition-all">chevron_right</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PRODUCT SEARCH MODAL */}
      {isProductSearchModalOpen && (
        <div className="fixed inset-0 bg-slate-900/80 z-[60] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col animate-in zoom-in duration-300">
            <div className="p-6 border-b border-slate-200 flex justify-between items-center bg-slate-50/50">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined">inventory_2</span>
                </div>
                <h3 className="text-xl font-bold text-slate-900 font-display">Seleccionar Productos</h3>
              </div>
              <button 
                onClick={() => setIsProductSearchModalOpen(false)} 
                className="p-2 rounded-full hover:bg-slate-200 text-slate-400 transition-colors"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="p-6 border-b border-slate-100 bg-white flex flex-col md:flex-row gap-4">
              <div className="relative flex-1">
                <input
                  type="text"
                  placeholder="Buscar por nombre, SKU, descripción, marca o categoría..."
                  value={productSearchTerm}
                  onChange={(e) => setProductSearchTerm(e.target.value)}
                  className="w-full pl-12 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none font-display shadow-inner"
                  autoFocus
                />
                <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">search</span>
              </div>
              <div className="w-full md:w-48">
                <select 
                  value={productTypeFilter} 
                  onChange={e => setProductTypeFilter(e.target.value)}
                  className="w-full py-3 px-4 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none font-display text-slate-700"
                >
                  <option value="all">Todos los tipos</option>
                  <option value="venta">Venta</option>
                  <option value="alquiler">Alquiler</option>
                  <option value="ambos">Ambos</option>
                </select>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-slate-50/30">
              <div className="grid grid-cols-1 gap-3">
                {filteredModalProducts.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 font-display">
                    No se encontraron productos disponibles
                  </div>
                ) : (
                  filteredModalProducts.map((product) => {
                    const isOutOfStock = product.stock_quantity <= 0;
                    const productImgUrl = getFirstProductImage(product.image_urls);
                    return (
                      <div
                        key={product.id}
                        onClick={() => {
                          if (!isOutOfStock) {
                            handleAddProduct(product);
                            setIsProductSearchModalOpen(false);
                          }
                        }}
                        className={`p-4 border rounded-2xl flex items-center gap-4 transition-all group ${
                          isOutOfStock 
                            ? 'border-slate-100 bg-slate-50 opacity-60 cursor-not-allowed' 
                            : 'border-white bg-white shadow-sm hover:shadow-md hover:border-primary/20 cursor-pointer active:scale-[0.99]'
                        }`}
                      >
                        <div className="size-12 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0 border border-slate-200 overflow-hidden relative text-slate-400">
                          {productImgUrl ? (
                            <Image
                              src={productImgUrl}
                              alt={product.name}
                              fill
                              sizes="48px"
                              className="object-cover"
                            />
                          ) : (
                            <span className="material-symbols-outlined">inventory_2</span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-slate-900 font-display group-hover:text-primary transition-colors">
                              {product.name}
                            </p>
                            {product.product_type === 'alquiler' && (
                              <span className="px-2 py-0.5 bg-purple-100 text-purple-600 text-[10px] font-black rounded uppercase tracking-widest">
                                Alquiler
                              </span>
                            )}
                            {isOutOfStock && (
                              <span className="px-2 py-0.5 bg-red-100 text-red-600 text-[10px] font-black rounded uppercase tracking-widest">
                                Agotado
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 font-display mt-0.5">
                            SKU: <span className="font-mono">{product.sku}</span> • Stock: <span className={`font-bold ${product.stock_quantity <= 5 ? 'text-amber-600' : 'text-slate-700'}`}>{product.stock_quantity}</span>
                          </p>
                        </div>
                        <div className="text-right">
                          <p className={`font-black text-lg font-display ${isOutOfStock ? 'text-slate-400' : 'text-primary'}`}>
                            ${formatCurrency(product.price)}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal de Informe */}
      {isReportModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                  <span className="material-symbols-outlined text-[24px]">
                    analytics
                  </span>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 font-display">
                    Generar Informe de Cotizaciones
                  </h3>
                  <p className="text-xs text-slate-500 font-display">
                    Exporta las cotizaciones a un archivo Excel (.xlsx)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsReportModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 transition-colors"
                disabled={isGeneratingReport}
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-1">
                    Fecha Desde
                  </label>
                  <input
                    type="date"
                    value={reportStartDate}
                    onChange={(e) => setReportStartDate(e.target.value)}
                    disabled={isGeneratingReport}
                    className="w-full text-sm border-slate-200 rounded-xl focus:ring-primary focus:border-primary transition-all p-2.5"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-1">
                    Fecha Hasta
                  </label>
                  <input
                    type="date"
                    value={reportEndDate}
                    onChange={(e) => setReportEndDate(e.target.value)}
                    disabled={isGeneratingReport}
                    className="w-full text-sm border-slate-200 rounded-xl focus:ring-primary focus:border-primary transition-all p-2.5"
                  />
                </div>
              </div>

              <div className="p-4 bg-primary/5 rounded-xl border border-primary/10 space-y-2">
                {hasActiveFilters ? (
                  <>
                    <p className="text-[11px] text-primary font-bold">
                      Filtros activos aplicados ({filteredQuotes.length}{' '}
                      {filteredQuotes.length === 1 ? 'cotización' : 'cotizaciones'}):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {searchTerm.trim() !== '' && (
                        <span className="px-2 py-0.5 bg-white text-primary border border-primary/20 rounded-md text-[10px] font-bold">
                          Búsqueda: &ldquo;{searchTerm.trim()}&rdquo;
                        </span>
                      )}
                      {statusFilter !== 'all' && (
                        <span className="px-2 py-0.5 bg-white text-primary border border-primary/20 rounded-md text-[10px] font-bold">
                          Estado: {statusFilter}
                        </span>
                      )}
                      {userFilter !== 'all' && (
                        <span className="px-2 py-0.5 bg-white text-primary border border-primary/20 rounded-md text-[10px] font-bold">
                          Creado por: {userFilter}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-primary font-medium leading-relaxed">
                      El informe se generará únicamente para las cotizaciones que
                      cumplen con estos filtros.
                    </p>
                  </>
                ) : (
                  <p className="text-[11px] text-primary font-medium leading-relaxed">
                    <span className="font-bold">Nota:</span> El informe incluirá
                    las cotizaciones creadas en este rango de fechas con sus
                    productos, cantidades, valor, estado y creador.
                  </p>
                )}
              </div>
            </div>

            <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-3">
              <button
                onClick={() => setIsReportModalOpen(false)}
                className="flex-1 px-4 py-2.5 text-slate-600 font-bold text-sm hover:bg-slate-100 rounded-xl transition-all"
                disabled={isGeneratingReport}
              >
                Cancelar
              </button>
              <button
                onClick={handleGenerateReport}
                disabled={isGeneratingReport}
                className="flex-1 px-4 py-2.5 bg-primary text-white font-bold text-sm rounded-xl hover:bg-primary-dark transition-all shadow-md shadow-primary/20 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isGeneratingReport ? (
                  <>
                    <div className="size-4 border-2 border-white/30 border-t-white animate-spin rounded-full"></div>
                    Generando...
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[18px]">
                      download
                    </span>
                    Descargar XLSX
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      <AdminActionFooter>
        <button 
          onClick={handleOpenCreateModal}
          className="flex-1 flex items-center justify-center gap-2 bg-primary text-white p-4 rounded-xl font-bold shadow-lg shadow-primary/20 hover:bg-primary-dark transition-all active:scale-95"
        >
          <Plus size={20} />
          Crear Cotización
        </button>
      </AdminActionFooter>
    </div>
  );
}

export default function AdminQuotesPage() {
  usePageTitle('Cotizaciones');
  return (
    <RoleGuard allowedRoles={['Admin', 'Ejecutivo de cuenta']}>
      <Suspense fallback={<div>Cargando...</div>}>
        <AdminQuotesPageContent />
      </Suspense>
    </RoleGuard>
  );
}
