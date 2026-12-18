
// {{MODULE_ADDITIONS}}




function evrc_init() 
{	
	_InitDecoder();
	_InitEncoder();
}

function evrc_decode(buff)
{
	var framenum = buff[12];
	var i = 0;
	var rate = 3;
	var pEvrc = _malloc(23);
	var pPcm  = _malloc(320);
	var pcmArray = new Uint8Array(320);	
	var pcmBuff = new Uint8Array(3200);	
	var pcmBuff2 = new Uint8Array(1600);	
	
	if(framenum == 10)
	{
		for(i=0; i<framenum; i++)
		{
			if(buff.length == 128)
			{
				if(i==0)
				{
					Module.HEAP8.set(buff.slice(16, 16+22), pEvrc);
					rate = 4;
				}
				else
				{
					Module.HEAP8.set(buff.slice(28+i*10, 38+i*10), pEvrc);
				}
			}
			else
			{
				Module.HEAP8.set(buff.slice(16+i*10, 26+i*10), pEvrc);					
			}
			_evrc_decode(pEvrc, pPcm, rate);
			
			for (var j = 0; j < 320; j++) 
			{
				pcmArray[j] = Module.HEAP8[pPcm + j];
			}
			pcmBuff.set(pcmArray, i*320);
		}	
		_free(pPcm);
		_free(pEvrc);
		return pcmBuff.buffer;		
	}
	else
	{
		for(i=0; i<framenum; i++)
		{
			if(buff.length == 78)
			{
				if(i==0)
				{
					Module.HEAP8.set(buff.slice(16, 16+22), pEvrc);
					rate = 4;
				}
				else
				{
					Module.HEAP8.set(buff.slice(28+i*10, 38+i*10), pEvrc);
				}
			}
			else
			{
				Module.HEAP8.set(buff.slice(16+i*10, 26+i*10), pEvrc);					
			}
			_evrc_decode(pEvrc, pPcm, rate);
			
			for (var j = 0; j < 320; j++) 
			{
				pcmArray[j] = Module.HEAP8[pPcm + j];
			}
			pcmBuff2.set(pcmArray, i*320);
		}	
		_free(pPcm);
		_free(pEvrc);
		return pcmBuff2.buffer;		
	}
}

function uint16Increment(value) {
  return '0x' + value.toString(16).padStart(2, '0');
}
var hex = 0;
function evrc_encode(buff, uidArr)
{
	var i = 0;
	var pEvrc = _malloc(100);
	var pPcm  = _malloc(320);
	var evrcArray = new Uint8Array(100);	
		
	for(i=0; i<10; i++)
	{
		Module.HEAP8.set(buff.slice(i*320, i*320+320), pPcm);
		_evrc_encode(pEvrc+i*10, pPcm, 3);
	}
	
	for (i = 0; i < 100; i++) 
	{
		evrcArray[i] = Module.HEAP8[pEvrc+i];
	}		
	_free(pPcm);
	_free(pEvrc);
	
	var pSend = new Uint8Array(116);
	pSend[0] = 0xC0;pSend[1] = 0x6F;

  pSend[2] = hex >> 8 & 0xFF;
  pSend[3] = hex & 0xFF;
	pSend[4] = 0x00;pSend[5] = 0x00;pSend[6] = 0x00;pSend[7] = 0x00;
	
	pSend[8] = uidArr[0];pSend[9] = uidArr[1];pSend[10] = uidArr[2];pSend[11] = uidArr[3];
	
	pSend[12] = 10;pSend[13] = 0xAA;pSend[14] = 0xAA;pSend[15] = 0xA0;
	
	pSend.set(evrcArray,16);

  hex++;
  if(hex == 65536){
    hex=0;
  }
	console.log('++++++数据', pSend[3]);
	return pSend;
}

function Utf8ArrayToStr(array) 
{
	var out, i, len, c;
	var char2, char3;
 
	out = "";
	len = array.length;
	i = 0;
	while(i < len) 
	{
		c = array[i++];
		switch(c >> 4)
		{ 
			case 0: case 1: case 2: case 3: case 4: case 5: case 6: case 7:
			// 0xxxxxxx
			out += String.fromCharCode(c);
			break;
			
			case 12: case 13:
			// 110x xxxx   10xx xxxx
			char2 = array[i++];
			out += String.fromCharCode(((c & 0x1F) << 6) | (char2 & 0x3F));
			break;
			
			case 14:
			// 1110 xxxx  10xx xxxx  10xx xxxx
			char2 = array[i++];
			char3 = array[i++];
			out += String.fromCharCode(((c & 0x0F) << 12) |((char2 & 0x3F) << 6) |((char3 & 0x3F) << 0));
			break;
		}
	}
 
	return out;
}

function proto_unpack_login_ack(packet, len)
{
	var pPack = _malloc(len);
	var pOut = _malloc(2000);
	
	_memset(pPack, 0, len);
	_memset(pOut, 0, 2000);
	
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_login_ack(pOut, pPack, len);
	console.log("return value:", ret);
	
	if(ret == 0)
	{
		_free(pOut); _free(pPack);
		var strOut = "登录失败!";
		console.log(strOut);
		return ret;				
	}
	else
	{
		ret = ret-1;
		var pOutBuff = new Uint8Array(ret);	
		
		for (var j = 0; j < ret; j++) 
		{
			pOutBuff[j] = Module.HEAP8[pOut + j];
		}
		
		var strOut = Utf8ArrayToStr(pOutBuff);
		
		_free(pOut); _free(pPack);
		
		console.log(strOut);
		return strOut;	
	}		
}

function proto_unpack_enter_group_ack(packet, len)
{
	var pPack = _malloc(len);
	_memset(pPack, 0, len);
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_enter_group_ack(pPack, len);
	_free(pPack);
	console.log("RequestMic Result:", ret);
	return ret;
}	

function proto_unpack_request_mic_ack(packet, len)
{
	var pPack = _malloc(len);
	_memset(pPack, 0, len);
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_request_mic_ack(pPack, len);
	_free(pPack);
	console.log("RequestMic Result:", ret);
	return ret;
}

function proto_unpack_temp_call_ack(packet, len)
{
	var pPack = _malloc(len);
	_memset(pPack, 0, len);
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_temp_call_ack(pPack, len);
	_free(pPack);
	console.log("RequestMic Result:", ret);
	return ret;
}

function proto_unpack_member_get_mic(packet, len)
{
	var pPack = _malloc(len);
	var pOut = _malloc(2000);
	
	_memset(pPack, 0, len);
	_memset(pOut, 0, 2000);
	
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_member_get_mic(pOut, pPack, len)-1;

	var pOutBuff = new Uint8Array(ret);	
	console.log("return value:", ret);
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}
	
	var strOut = Utf8ArrayToStr(pOutBuff);
	_free(pOut); _free(pPack);
	
	console.log(strOut);
	return strOut;		
}

function proto_unpack_temp_call_arrived(packet, len)
{
	var pPack = _malloc(len);
	var pOut = _malloc(2000);
	
	_memset(pPack, 0, len);
	_memset(pOut, 0, 2000);
	
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_temp_call_arrived(pOut, pPack, len)-1;
	var pOutBuff = new Uint8Array(ret);	
	console.log("return value:", ret);
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}
	
	var strOut = Utf8ArrayToStr(pOutBuff);
	_free(pOut); _free(pPack);
	
	console.log(strOut);
	return strOut;		
}	

function proto_unpack_query_group_ack(packet, len)
{
	var pPack = _malloc(len);
	var pOut = _malloc(1024*200);
	
	_memset(pPack, 0, len);
	_memset(pOut, 0, 1024*200);
	
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_query_group_ack(pPack, len, pOut);

	if(ret == 0)
	{
		_free(pOut); _free(pPack);
		var strOut = "获取群组列表失败!";
		console.log(strOut);
		return ret;				
	}
	else	
	{
		ret = ret-1;
		var pOutBuff = new Uint8Array(ret);	
		console.log("return value:", ret);
		
		for (var j = 0; j < ret; j++) 
		{
			pOutBuff[j] = Module.HEAP8[pOut + j];
		}
		
		_free(pOut); _free(pPack);
		
		var strOut = Utf8ArrayToStr(pOutBuff);
		console.log(strOut);
		return strOut;		
	}
}

function proto_unpack_query_member_ack(packet, len)
{
	var pPack = _malloc(len);
	var pOut = _malloc(1024*200);
	
	_memset(pPack, 0, len);
	_memset(pOut, 0, 1024*200);
	
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_query_member_ack(pPack, len, pOut);
	if(ret == 0)
	{
		_free(pOut); _free(pPack);
		var strOut = "获取成员列表失败!";
		console.log(strOut);
		return ret;				
	}
	else
	{		
		ret = ret-1;
		var pOutBuff = new Uint8Array(ret);	
		console.log("return value:", ret);
		
		for (var j = 0; j < ret; j++) 
		{
			pOutBuff[j] = Module.HEAP8[pOut + j];
		}
		
		_free(pOut); _free(pPack);
		
		var strOut = Utf8ArrayToStr(pOutBuff);
		console.log(strOut);
		return strOut;	
	}	
}

function proto_make_login_packet(acc, pwd)
{
	var pAcc = _malloc(50);
	var pPwd = _malloc(50);
	var pOut = _malloc(200);
	
	_memset(pAcc, 0, 50);
	_memset(pPwd, 0, 50);
	_memset(pOut, 0, 200);
	
	console.log(acc, pwd);
	
	const encoder = new TextEncoder();

	Module.HEAP8.set(encoder.encode(acc), pAcc);	
	Module.HEAP8.set(encoder.encode(pwd), pPwd);
	
	var ret = _proto_make_login_packet(pAcc, pPwd, pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	console.log("return value:", ret);
		
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}
	
	_free(pOut);
	_free(pAcc);
	_free(pPwd);
	
	console.log(pOutBuff);
	return pOutBuff;
}

function proto_make_enter_group_packet(gid)
{
	var pOut = _malloc(200);
	_memset(pOut, 0, 200);
	
	var ret = _proto_make_enter_group_packet(gid, pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}	

	_free(pOut);
	console.log(pOutBuff);
	return pOutBuff;		
}

function proto_make_temp_call_packet(uid)
{
	var pOut = _malloc(200);
	_memset(pOut, 0, 200);
	
	var ret = _proto_make_temp_call_packet(uid, pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}	

	_free(pOut);
	console.log(pOutBuff);
	return pOutBuff;		
}	

function proto_make_temp_call_packet_ex(uids)
{
	var pUids = _malloc(500);
	var pOut = _malloc(200);
	_memset(pOut, 0, 200);
	_memset(pUids, 0, 500);
	
	const encoder = new TextEncoder();
	Module.HEAP8.set(encoder.encode(uids), pUids);
	
	var ret = _proto_make_temp_call_packet_ex(pUids, pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}	

	_free(pOut);
	_free(pUids);
	console.log(pOutBuff);
	return pOutBuff;		
}

function proto_make_request_mic_packet()
{
	var pOut = _malloc(200);
	_memset(pOut, 0, 200);
	
	var ret = _proto_make_request_mic_packet(pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}	

	_free(pOut);
	console.log(pOutBuff);
	return pOutBuff;		
}

function proto_make_release_mic_packet()
{
	var pOut = _malloc(200);
	_memset(pOut, 0, 200);
	
	var ret = _proto_make_release_mic_packet(pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}	

	_free(pOut);
	console.log(pOutBuff);
	return pOutBuff;		
}	

function proto_make_ping_packet()
{
	var pOut = _malloc(200);
	_memset(pOut, 0, 200);
	
	var ret = _proto_make_ping_packet(pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}	

	_free(pOut);
	console.log(pOutBuff);
	return pOutBuff;		
}	

function proto_make_query_group_packet()
{
	var pOut = _malloc(200);
	_memset(pOut, 0, 200);
	
	var ret = _proto_make_query_group_packet(pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}	

	_free(pOut);
	console.log(pOutBuff);
	return pOutBuff;		
}	

function proto_make_query_member_packet(gid)
{
	var pOut = _malloc(200);
	_memset(pOut, 0, 200);
	
	var ret = _proto_make_query_member_packet(gid, pOut);
	var pOutBuff = new Uint8Array(ret);	
	
	for (var j = 0; j < ret; j++) 
	{
		pOutBuff[j] = Module.HEAP8[pOut + j];
	}	

	_free(pOut);
	console.log(pOutBuff);
	return pOutBuff;		
}	


function proto_unpack_member_report_alarm(packet, len)
{
	var pPack = _malloc(len);
	var pOut = _malloc(2000);
	
	_memset(pPack, 0, len);
	_memset(pOut, 0, 2000);
	
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_member_report_alarm(pOut, pPack, len);
	if(ret == 0)
	{
		_free(pOut); _free(pPack);
		var strOut = "无效告警包!";
		console.log(strOut);
		return strOut;				
	}
	else
	{		
		ret = ret-1;
		var pOutBuff = new Uint8Array(ret);	
		console.log("return value:", ret);
		
		for (var j = 0; j < ret; j++) 
		{
			pOutBuff[j] = Module.HEAP8[pOut + j];
		}
		
		_free(pOut); _free(pPack);
		
		var strOut = Utf8ArrayToStr(pOutBuff);
		console.log(strOut);
		return strOut;	
	}	
}

function proto_unpack_member_send_broadcast(packet, len)
{
	var pPack = _malloc(len);
	var pOut = _malloc(2000);
	
	_memset(pPack, 0, len);
	_memset(pOut, 0, 2000);
	
	Module.HEAP8.set(packet, pPack);
	var ret = _proto_unpack_member_send_broadcast(pOut, pPack, len);
	if(ret == 0)
	{
		_free(pOut); _free(pPack);
		var strOut = "无效告警包!";
		console.log(strOut);
		return strOut;				
	}
	else
	{		
		ret = ret-1;
		var pOutBuff = new Uint8Array(ret);	
		console.log("return value:", ret);
		
		for (var j = 0; j < ret; j++) 
		{
			pOutBuff[j] = Module.HEAP8[pOut + j];
		}
		
		_free(pOut); _free(pPack);
		
		var strOut = Utf8ArrayToStr(pOutBuff);
		console.log(strOut);
		return strOut;	
	}	
}
