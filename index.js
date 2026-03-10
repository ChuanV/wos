const axios = require('axios');
const CryptoJS = require("crypto-js");
const express = require('express');
const expressWs = require('express-ws')(express());
const app = expressWs.app;
const utils = require('./utils');

const headers = {
  'accept-encoding': 'gzip, deflate, br, zstd',
  'accept-language': 'zh-CN,zh;q=0.9',
  'cache-control': 'max-age=0',
  'priority': 'u=0, i',
  'origin': 'https://wos-giftcode.centurygame.com',
  'referer': 'https://wos-giftcode.centurygame.com/',
  'sec-ch-ua': '"Google Chrome";v="137", "Chromium";v="137", "Not/A)Brand";v="24"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36'
};
function generateSign (params) {
  // 1. 获取所有键并排序
  const keys = Object.keys(params).sort();

  // 2. 拼接成 key1=value1&key2=value2 格式
  const queryString = keys.reduce((acc, key) => {
    const value = typeof params[key] === "object"
      ? JSON.stringify(params[key])
      : params[key];
    return (acc ? acc + "&" : "") + key + "=" + value;
  }, "");
  // 3. 加盐计算 MD5（盐值: tB87#kPtkxqOS2）
  const salt = "tB87#kPtkxqOS2";
  const sign = CryptoJS.MD5(queryString + salt).toString(CryptoJS.enc.Hex);

  // 4. 返回 { sign, ...params }
  return { sign, ...params };
}
function ResHandler (res) {
  if (res?.data?.code !== 0) {
    console.log('Info=======', res.data)
    //  sse.send({ message: JSON.stringify(res.data) });
  }
  return res.data;
}
const getPlayer = (id) => {
  const time = Date.now();
  return axios({
    url: 'https://wos-giftcode-api.centurygame.com/api/player',
    method: 'post',
    data: generateSign({
      fid: id,
      time: time,
    }),
    headers,
  }).then(ResHandler)
};
// console.log(generateSign({fid: 410677303, time: 1750495130022, init: 0}));
const getCaptcha = (id) => {
  const time = Date.now();
  return axios({
    url: 'https://wos-giftcode-api.centurygame.com/api/captcha',
    method: 'post',
    data: generateSign({
      fid: id,
      time: time,
      init: 0,
    }),
    headers,
  }).then(ResHandler)
}
const getOcrResult = (base64Str) => {
  return axios({
    url: 'http://127.0.0.1:5000/ocr',
    method: 'post',
    data: {
      image: base64Str
    },
    headers,
  }).then(res => res.data)
}
const getGiftCode = (query = {}) => {
  return axios({
    url: 'https://wos-giftcode-api.centurygame.com/api/gift_code',
    method: 'post',
    data: generateSign(query),
    headers,
  }).then(ResHandler)
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// 重试5次获取验证，长度为4为正确
const getCaptchaText = async (id,userId) => {
  const handler = async (i) => {
    if (i > 5) return { code: 1, msg: '重试超过5次,验证码识别失败' }
    await sleep(2000);
    const captRes = await getCaptcha(id);
    if (captRes.code === 1 && captRes?.err_code === 40100) {
      const delay = utils.getSecondsToNextMinute();
      console.log('验证码获取频繁,等待中...')
      const second = Math.round(delay / 1000);
      sendMessageToUser(userId,`验证码获取频繁,等待中(${second}s)...`);
      await sleep(delay);
    }
    if (!captRes?.data?.img) {
      i++;
      return handler(i);
    }
    const ocrRes = await getOcrResult(captRes?.data?.img);
    if (ocrRes?.result?.length !== 4) {
      i++;
      return handler(i);
    }
    return { code: 0, data: ocrRes?.result };
  }
  return handler(0);
}
const giftCodeExchange = async (id, cdk, uname,userId) => {
  const handler = async (i, uname) => {
    const uText = `${id}-【${uname}】`;
    if (i > 5) return { code: 1, msg: `${uText}:重试超过5次,礼品码兑换失败` }
    await sleep(1000);
    const ocrRes = await getCaptchaText(id,userId);
    if (ocrRes.code === 0) {
      const giftRes = await getGiftCode({
        fid: id,
        time: Date.now(),
        cdk,
        captcha_code: ocrRes?.data
      });
      if (giftRes?.code === 0) {
        return { code: 0, data: giftRes?.data, msg: `${uText}:兑换成功` };
      } else if (giftRes?.code === 1 && giftRes?.err_code === 40008) {
        return { code: 0, data: giftRes?.data, msg: `${uText}:已经兑换过了` };
      } else if (giftRes?.code === 1 && giftRes?.err_code === 40014) {
        return { code: 0, data: giftRes?.data, msg: `兑换码不存在` };
      } else if (giftRes?.code === 1 && giftRes?.err_code === 40007) {
        return { code: 0, data: giftRes?.data, msg: `兑换码已过期` };
      } else {
        i++;
        return handler(i, uname);
      }
    } else {
      i++;
      return handler(i, uname);
    }
  }
  return handler(0, uname);
}
const giftCodeEntry = async (id, cdk,userId) => {
  const res = await getPlayer(id);
  if (res.code !== 0) {
    res.msg = `${id}:${res.msg}`;
    sendMessageToUser(userId,JSON.stringify(res));
    return res;
  };
  const uname = res?.data?.nickname;
  const uText = `${id}-【${uname}】`;
  sendMessageToUser(userId,`${uText}: 登录成功`);
  const ocrRes = await giftCodeExchange(id, cdk, uname,userId);
  sendMessageToUser(userId,`${ocrRes?.msg}`);
  return ocrRes;
}
app.use(express.static('public'));
app.get('/gift', (req, res) => {
  res.sendFile(__dirname + '/public/gift.html')
})
app.get('/gift2', (req, res) => {
  res.sendFile(__dirname + '/public/gift-old.html')
})
app.get('/', (req, res) => {
  res.sendFile(__dirname + '/public/gift-old.html')
})
const userConnections = new Map();
function sendMessageToUser(userId, message) {
    const ws = userConnections.get(userId);
    if (ws && ws.readyState === ws.OPEN) {
        ws.send(message); // 发送消息给用户
    } else {
        console.log('User not connected or not found');
    }
};
app.ws('/websocket', function(ws, req) {
    const userId = req.query.userId; // 假设用户ID是通过查询参数传递的
    if (!userId) {
        ws.close(); // 如果没有用户ID，则关闭连接
        return;
    }
    userConnections.set(userId, ws); // 存储WebSocket连接
    ws.on('message', function(msg) {
        console.log('Received:', msg);
    });
    ws.on('close', function() {
        userConnections.delete(userId); // 删除连接
    });
});
app.get('/api/gift_code', async (req, res) => {
  const { fids, cdk, userId} = req.query;
  if (!fids || !cdk) return res.json({ code: 1, msg: '缺少参数' });
  try {
    const ids = fids.split(',').map(id => parseInt(id)).filter(Boolean);
    let resultArrs = [];
    for (let i = 0; i < ids.length; i++) {
      const result = await giftCodeEntry(ids[i], cdk,userId);
      if(result.msg === '兑换码不存在'){
          res.json([result]);
          break;
      }
      resultArrs.push(result)
      if (i === ids.length - 1) {
        res.json(resultArrs);
      }
    }
  } catch (e) {
    console.log('Error======', e);
    res.json({ code: 1, msg: '服务器异常', eStr: JSON.stringify(e) })
  }
})
app.listen(3000, () => {
  console.log('服务启动成功')
})
