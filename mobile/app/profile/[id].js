import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, Share, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSelector } from 'react-redux';
import { Feather } from '../../src/components/native/Icon';
import { usersApi, listingsApi, reviewsApi, followsApi } from '../../src/api/client';
import { selectUser } from '../../src/store/authSlice';
import { Screen, Notice, BackButton, usePalette } from '../../src/components/native/Kit';
import { ListingCard } from '../../src/components/native/DiscoveryCards';
import PremiumBadge from '../../src/components/PremiumBadge';
import CreateListingModal from '../../src/components/listings/CreateListingModal';
import { mediaUrl } from '../../src/utils/media';

export default function UserProfileScreen() {
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams();
  const router = useRouter(), colors = usePalette();
  const me = useSelector(selectUser);
  const own = String(me?.id) === String(id);
  const [profile, setProfile] = useState(null), [rel, setRel] = useState(null);
  const [followsYou, setFollowsYou] = useState(false);
  const [listings, setListings] = useState([]), [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), [tab, setTab] = useState('Listings');
  const [creating, setCreating] = useState(false);
  const [people, setPeople] = useState(null), [peopleLoading, setPeopleLoading] = useState(false), [peopleError, setPeopleError] = useState('');
  const generation = useRef(0), followLock = useRef(false), peopleGeneration = useRef(0);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setError(''); setRel(null); setFollowsYou(false);
    try {
      const user = (await usersApi.getProfile(id)).data;
      const [relationship, followers, goods, ratings] = await Promise.allSettled([
        followsApi.relationship(id),
        me?.id && !own ? followsApi.getMyFollowers() : Promise.resolve({ data: [] }),
        listingsApi.getByUser(id), reviewsApi.forUser(id),
      ]);
      if (request !== generation.current) return;
      setProfile(user);
      setRel(relationship.status === 'fulfilled' ? relationship.value.data : null);
      setFollowsYou(followers.status === 'fulfilled' && Array.isArray(followers.value.data) && followers.value.data.some(p => String(p.id || p.userId || p) === String(id)));
      setListings(goods.status === 'fulfilled' && Array.isArray(goods.value.data) ? goods.value.data : []);
      setReviews(ratings.status === 'fulfilled' && Array.isArray(ratings.value.data) ? ratings.value.data : []);
      if (relationship.status === 'rejected' || goods.status === 'rejected' || ratings.status === 'rejected') setError('Some profile information could not be loaded. Please retry.');
    } catch { if (request === generation.current) { setProfile(null); setError('Could not load this profile. Please retry.'); } }
    finally { if (request === generation.current) setLoading(false); }
  }, [id, me, own]);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) load(); });
    return () => { active = false; generation.current++; };
  }, [load]);
  const follow = async () => {
    if (!me) { router.push('/login'); return; }
    if (followLock.current || !rel || own || rel.blocked || rel.blockedBy) return;
    followLock.current = true; setBusy(true);
    const request = generation.current;
    try {
      if (rel.isFollowing || rel.followRequested) await followsApi.unfollow(id);
      else await followsApi.follow(id);
      const result = await followsApi.relationship(id);
      if (request === generation.current) {
        setRel(result.data);
        if (profile.privateAccount && result.data.isFollowing && !rel.isFollowing) await load();
      }
    } catch (e) { Alert.alert('Could not update follow status', e.response?.data?.error || 'Please retry.'); }
    finally { followLock.current = false; setBusy(false); }
  };
  const openPeople = async kind => {
    const request = ++peopleGeneration.current;
    setPeople({ kind, rows: [] }); setPeopleLoading(true); setPeopleError('');
    try {
      const { data } = await (kind === 'Followers' ? followsApi.getMyFollowers() : followsApi.getMyFollowing());
      if (request === peopleGeneration.current) setPeople({ kind, rows: Array.isArray(data) ? data : [] });
    } catch { if (request === peopleGeneration.current) setPeopleError('Could not load this list.'); }
    finally { if (request === peopleGeneration.current) setPeopleLoading(false); }
  };
  const closePeople = () => { peopleGeneration.current++; setPeople(null); };
  const restricted = !own && (profile?.privateAccount && !rel?.isFollowing || rel?.blocked || rel?.blockedBy);
  const followLabel = rel?.isFollowing ? 'Following' : rel?.followRequested ? 'Requested' : followsYou ? 'Follow back' : profile?.privateAccount ? 'Request to follow' : 'Follow';
  const following = !!(rel?.isFollowing || rel?.followRequested);
  const cardW = (width - 32 - 12) / 2;
  const name = profile ? (profile.fullName || profile.username || 'Member') : '';
  const message = () => (me ? router.push({ pathname: '/(tabs)/messages', params: { partnerId: id, partnerName: profile.fullName || profile.username, partnerAvatar: profile.avatarUrl || '' } }) : router.push('/login'));
  const share = () => Share.share({ message: `${name} on HustleSpace: https://hustlespace.space/profile/${id}` });
  const stats = [
    ['Followers', rel?.followers, own && !restricted && !!rel],
    ['Following', rel?.following, own && !restricted && !!rel],
    ['Listings', listings.length, false],
    ['Rating', profile?.avgRating != null && Number(profile.avgRating) > 0 ? Number(profile.avgRating).toFixed(1) : null, false],
  ];

  return <Screen back showHeader={false}>
    {loading ? <View style={{ paddingTop: 60 }}><Notice loading message="Loading profile…" /></View> : <>
      {!profile && <View style={{ paddingTop: 50, gap: 12 }}><BackButton /><Notice message={error || 'This profile is unavailable.'} onRetry={load} /></View>}
      {profile && <>
        {/* Cover */}
        <View style={{ marginHorizontal: -20, marginTop: -20, height: Math.round(width * 0.5), backgroundColor: colors.purpleSoft }}>
          {profile.shopBannerUrl ? <Image source={{ uri: mediaUrl(profile.shopBannerUrl) }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
            : <LinearGradient colors={[colors.purple, '#4C1D95']} style={{ flex: 1 }} />}
          <View style={{ position: 'absolute', top: 12, left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between' }}>
            <BackButton overlay />
            <Pressable onPress={share} accessibilityRole="button" accessibilityLabel="Share profile" style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#00000066', alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="share-2" size={18} color="#FFF" />
            </Pressable>
          </View>
        </View>

        {/* Identity */}
        <View style={{ marginTop: -52, gap: 10 }}>
          <View style={{ width: 104, height: 104, borderRadius: 52, borderWidth: 4, borderColor: colors.bg, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {profile.avatarUrl ? <Image source={{ uri: mediaUrl(profile.avatarUrl) }} style={{ width: '100%', height: '100%' }} />
              : <Text style={{ color: colors.purple, fontSize: 40, fontWeight: '900' }}>{name[0].toUpperCase()}</Text>}
          </View>
          <View style={{ gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text numberOfLines={2} style={{ color: colors.text, fontSize: 24, fontWeight: '800', lineHeight: 30, flexShrink: 1 }}>{name}</Text>
              {profile.idVerified && <Feather name="badge-check" size={20} color={colors.purple} accessibilityLabel="Verified" />}
              <PremiumBadge active={profile.premium} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              {!!profile.username && <Text style={{ color: colors.muted, fontSize: 14 }}>@{profile.username}</Text>}
              {followsYou && <View style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: colors.soft, justifyContent: 'center' }}><Text style={{ color: colors.text, fontSize: 11, fontWeight: '700' }}>Follows you</Text></View>}
              {profile.privateAccount && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Feather name="lock" size={12} color={colors.muted} /><Text style={{ color: colors.muted, fontSize: 12 }}>Private</Text></View>}
            </View>
          </View>
          {!!profile.bio && <Text style={{ color: colors.text, fontSize: 15, lineHeight: 22 }}>{profile.bio}</Text>}
          {!!profile.city && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Feather name="map-pin" size={14} color={colors.muted} /><Text style={{ color: colors.muted, fontSize: 14 }}>{profile.city}</Text></View>}

          {/* Actions */}
          {own ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={() => router.push('/profile/edit')} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, height: 46, borderRadius: 23, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}>
                <Feather name="pencil" size={16} color={colors.text} /><Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>Edit profile</Text>
              </Pressable>
              <Pressable onPress={() => setCreating(true)} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, height: 46, borderRadius: 23, backgroundColor: colors.lime, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}>
                <Feather name="plus" size={16} color={colors.onLime} /><Text style={{ color: colors.onLime, fontWeight: '800', fontSize: 15 }}>Add listing</Text>
              </Pressable>
            </View>
          ) : rel?.blocked || rel?.blockedBy ? (
            <Text style={{ color: colors.muted, fontSize: 14 }}>This connection is unavailable.</Text>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={follow} disabled={busy || (!!me && !rel)} accessibilityRole="button" accessibilityState={{ selected: following, busy }}
                style={({ pressed }) => ({ flex: 1, height: 46, borderRadius: 23, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: following ? colors.card : colors.lime, borderWidth: 1, borderColor: following ? colors.line : colors.lime, opacity: busy ? 0.6 : pressed ? 0.85 : 1 })}>
                <Feather name={rel?.isFollowing ? 'check' : rel?.followRequested ? 'clock' : 'user-plus'} size={16} color={following ? colors.text : colors.onLime} />
                <Text style={{ color: following ? colors.text : colors.onLime, fontWeight: '800', fontSize: 15 }}>{followLabel}</Text>
              </Pressable>
              <Pressable onPress={message} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, height: 46, borderRadius: 23, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}>
                <Feather name="message-circle" size={16} color={colors.text} /><Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>Message</Text>
              </Pressable>
            </View>
          )}

          {/* Stats */}
          <View style={{ flexDirection: 'row', paddingVertical: 12, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
            {stats.map(([label, value, tappable], i) => (
              <Pressable key={label} disabled={!tappable} onPress={() => openPeople(label)} accessibilityRole={tappable ? 'button' : 'text'} accessibilityLabel={`${value ?? 'no'} ${label}`}
                style={{ flex: 1, alignItems: 'center', gap: 2, borderLeftWidth: i ? 1 : 0, borderLeftColor: colors.line }}>
                <Text style={{ color: colors.text, fontSize: 17, fontWeight: '900' }}>{label === 'Rating' && value ? `★ ${value}` : value ?? '–'}</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {!!error && <Notice message={error} onRetry={load} />}

        {restricted ? (
          <View style={{ alignItems: 'center', gap: 8, padding: 26, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
            <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' }}><Feather name="lock" size={24} color={colors.muted} /></View>
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 16 }}>{profile.privateAccount ? 'This account is private' : 'Content unavailable'}</Text>
            <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>{profile.privateAccount ? 'Follow them to see their listings and reviews once they approve.' : 'You can’t see this profile’s content.'}</Text>
          </View>
        ) : <>
          <View style={{ flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: colors.soft }} accessibilityRole="tablist">
            {[['Listings', listings.length], ['Reviews', reviews.length]].map(([value, count]) => {
              const on = tab === value;
              return <Pressable key={value} onPress={() => setTab(value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={{ flex: 1, height: 42, borderRadius: 12, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.card : 'transparent' }}>
                <Text style={{ color: on ? colors.text : colors.muted, fontWeight: '700', fontSize: 14 }}>{value}</Text>
                <Text style={{ color: colors.muted, fontWeight: '700', fontSize: 12 }}>{count}</Text>
              </Pressable>;
            })}
          </View>
          {tab === 'Listings' ? (listings.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {listings.map(item => <ListingCard key={item.id} item={item} onOpen={() => router.push('/listing/' + item.id)} style={{ width: cardW }} />)}
            </View>
          ) : <EmptyState icon="tag" title={own ? 'You have no listings yet' : 'No listings yet'} body={own ? 'Add something to sell, a service or an event.' : 'Check back later.'} colors={colors} />)
            : (reviews.length ? reviews.map((review, index) => (
              <View key={review.id || index} style={{ padding: 14, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: colors.purple, fontWeight: '900' }}>{(review.reviewerName || review.authorName || '?')[0].toUpperCase()}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }} numberOfLines={1}>{review.reviewerName || review.authorName || 'Customer'}</Text>
                    {!!review.createdAt && <Text style={{ color: colors.muted, fontSize: 12 }}>{new Date(review.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}</Text>}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 1 }} accessibilityLabel={`${review.rating} out of 5 stars`}>
                    {[1, 2, 3, 4, 5].map(n => <Feather key={n} name="star" size={14} color={n <= review.rating ? '#D97706' : colors.line} fill={n <= review.rating ? '#D97706' : 'none'} />)}
                  </View>
                </View>
                {!!(review.comment || review.content) && <Text style={{ color: colors.text, fontSize: 14, lineHeight: 21 }}>{review.comment || review.content}</Text>}
              </View>
            )) : <EmptyState icon="star" title="No reviews yet" body="Reviews appear after completed orders and bookings." colors={colors} />)}
        </>}
      </>}
    </>}
    <CreateListingModal visible={creating} onClose={() => setCreating(false)} onCreated={load} />
    <Modal visible={!!people} animationType="slide" onRequestClose={closePeople} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
          <BackButton onPress={closePeople} label="Back to profile" />
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800' }}>{people?.kind}</Text>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}>
          {peopleLoading ? <Notice loading message="Loading…" /> : peopleError ? <Notice message={peopleError} onRetry={() => openPeople(people.kind)} /> : !people?.rows.length ? <Notice message="No accounts yet." /> : people.rows.map(person => (
            <Pressable key={person.id || person.userId} accessibilityRole="button" onPress={() => { closePeople(); router.push('/profile/' + (person.id || person.userId)); }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line, opacity: pressed ? 0.7 : 1 })}>
              <View style={{ width: 44, height: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' }}>
                {person.avatarUrl ? <Image source={{ uri: mediaUrl(person.avatarUrl) }} style={{ width: '100%', height: '100%' }} /> : <Text style={{ color: colors.purple, fontWeight: '900' }}>{(person.fullName || person.username || '?')[0].toUpperCase()}</Text>}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }} numberOfLines={1}>{person.fullName || person.username || 'Member'}</Text>
                {!!person.username && <Text style={{ color: colors.muted, fontSize: 13 }}>@{person.username}</Text>}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </Screen>;
}

function EmptyState({ icon, title, body, colors }) {
  return (
    <View style={{ alignItems: 'center', gap: 6, padding: 26, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }}>
      <Feather name={icon} size={24} color={colors.muted} />
      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{title}</Text>
      <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>{body}</Text>
    </View>
  );
}
